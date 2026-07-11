#!/usr/bin/env bun

import { Glob } from "bun";
import { mkdir, rm } from "node:fs/promises";
import path from "path";

async function main() {
  const project = await resolveProject();
  const checksOnly = process.argv.includes("--checks-only");

  await step("Cleaning build directory", () => deletePreviousBuild(project));
  await step("Electrical rules check", () => checkElectricalRules(project));
  await step("Design rules check", () => checkDesignRules(project));

  if (checksOnly) return;

  await step("Schematic PDF", () => generateSchematic(project));
  await step("JLCPCB BOM", () => generateJlcpcbBom(project));
  await step("Gerber files", () => generateGerberFiles(project));
  await step("Drill files", () => generateDrillFiles(project));
  await step("Gerber archive", () => createGerberArchive(project));
  await step("PCB layout PDF", () => generatePcbPdf(project));
  await step("Raw positions", () => generateRawPositions(project));
  await step("Placement CSV", () => generatePlacementCsv(project));
  await step("STEP model", () => generateStepModel(project));
  await step("Top render", () => generateRender(project, "top"));
  await step("Bottom render", () => generateRender(project, "bottom"));
}

async function step(name: string, fn: () => void | Promise<void>) {
  console.log(`${name}...`);
  await fn();
  console.log();
}

export interface Project {
  cwd: string;
  projectFile: string;
  projectName: string;
  schematicFile: string;
  pcbFile: string;
  buildDir: string;
  innerCopperLayers: string[];
}

async function resolveProject(): Promise<Project> {
  const cwd = process.cwd();
  const projectFile = await resolveProjectFile(cwd);
  const projectName = path.basename(projectFile, ".kicad_pro");
  const schematicFile = path.resolve(cwd, projectName + ".kicad_sch");
  const pcbFile = path.resolve(cwd, projectName + ".kicad_pcb");
  const buildDir = path.join(cwd, "build");
  const innerCopperLayers = await collectInnerCopperLayers(pcbFile);
  return { cwd, projectFile, projectName, buildDir, schematicFile, pcbFile, innerCopperLayers };
}

async function resolveProjectFile(cwd: string): Promise<string> {
  const projectFilePaths = await Array.fromAsync(new Glob("**/*.kicad_pro").scan({ cwd }));
  if (projectFilePaths.length > 1) {
    throw new Error("Multiple .kicad_pro files found: " + projectFilePaths.join(", "));
  }
  const filePath = projectFilePaths[0];
  if (!filePath) {
    throw new Error("No .kicad_pro file found");
  }
  return path.resolve(cwd, filePath);
}

async function collectBoardLayers(pcbFile: string) {
  const layers = [];
  let inLayers = false;

  const text = await Bun.file(pcbFile).text();
  for (const line of text.split("\n")) {
    const stripped = line.trim();
    if (stripped == "(layers") {
      inLayers = true;
    }
    if (inLayers && stripped == ")") {
      break;
    }
    if (inLayers) {
      const match = stripped.match(/"([^"]+)"/);
      if (match && match[1]) {
        layers.push(match[1]);
      }
    }
  }

  return layers;
}

async function collectInnerCopperLayers(pcbFile: string) {
  const layers = await collectBoardLayers(pcbFile);
  const innerLayerNumber = (layer: string) => Number(layer.match(/^In(\d+)\.Cu$/)?.[1]);
  return layers
    .filter((layer) => !Number.isNaN(innerLayerNumber(layer)))
    .sort((a, b) => innerLayerNumber(a) - innerLayerNumber(b));
}

function fabricationLayers(project: Project): string[] {
  return [
    "B.Cu",
    "B.Mask",
    "B.Paste",
    "B.SilkS",
    "B.CrtYd",
    "B.Fab",
    ...project.innerCopperLayers,
    "F.Cu",
    "F.Mask",
    "F.Paste",
    "F.SilkS",
    "F.CrtYd",
    "F.Fab",
    "Dwgs.User",
    "Cmts.User",
  ];
}

function runCommand(cwd: string, cmd: string[]) {
  const result = Bun.spawnSync({ cmd, cwd, stdout: "inherit" });
  if (result.exitCode !== 0) {
    throw new Error(`Command failed with code ${result.exitCode}\n\n${result.stderr.toString()}`);
  }
}

async function deletePreviousBuild(project: Project) {
  await rm(project.buildDir, { recursive: true, force: true });
  await mkdir(project.buildDir, { recursive: true });
}

function checkElectricalRules(project: Project) {
  runCommand(project.cwd, [
    "kicad-cli",
    "sch",
    "erc",
    "--output",
    path.join(project.buildDir, `${project.projectName}-erc.rpt`),
    "--format",
    "report",
    "--units",
    "mm",
    "--severity-warning",
    "--severity-error",
    "--exit-code-violations",
    project.schematicFile,
  ]);
}

function checkDesignRules(project: Project) {
  runCommand(project.cwd, [
    "kicad-cli",
    "pcb",
    "drc",
    "--output",
    path.join(project.buildDir, `${project.projectName}-drc.rpt`),
    "--format",
    "report",
    "--units",
    "mm",
    "--severity-warning",
    "--severity-error",
    "--refill-zones",
    "--schematic-parity",
    "--exit-code-violations",
    project.pcbFile,
  ]);
}

function generateSchematic(project: Project) {
  runCommand(project.cwd, [
    "kicad-cli",
    "sch",
    "export",
    "pdf",
    project.schematicFile,
    "--output",
    path.join(project.buildDir, "schematic.pdf"),
  ]);
}

function generateJlcpcbBom(project: Project) {
  runCommand(project.cwd, [
    "kicad-cli",
    "sch",
    "export",
    "bom",
    "--preset",
    "JLCPCB",
    "--format-preset",
    "CSV",
    "--output",
    path.join(project.buildDir, "bom_JLCPCB.csv"),
    project.schematicFile,
  ]);
}

function generateGerberFiles(project: Project) {
  const gerberLayers = [...fabricationLayers(project), "Edge.Cuts"];

  runCommand(project.cwd, [
    "kicad-cli",
    "pcb",
    "export",
    "gerbers",
    "--output",
    path.join(project.buildDir, "gerbers"),
    "--layers",
    gerberLayers.join(","),
    "--crossout-DNP-footprints-on-fab-layers",
    "--sketch-DNP-footprints-on-fab-layers",
    "--subtract-soldermask",
    "--precision",
    "5",
    project.pcbFile,
  ]);
}

function generateDrillFiles(project: Project) {
  runCommand(project.cwd, [
    "kicad-cli",
    "pcb",
    "export",
    "drill",
    "--output",
    path.join(project.buildDir, "gerbers"),
    "--format",
    "excellon",
    "--drill-origin",
    "absolute",
    "--excellon-units",
    "in",
    "--excellon-zeros-format",
    "decimal",
    "--gerber-precision",
    "5",
    project.pcbFile,
  ]);
}

function createGerberArchive(project: Project) {
  runCommand(project.buildDir, ["zip", "-r", "gerbers.zip", "gerbers"]);
}

function generatePcbPdf(project: Project) {
  const pcbPdfLayers = [
    ...fabricationLayers(project),
    "User.4",
    "User.3",
    "User.2",
    "User.1",
    "Edge.Cuts",
  ];

  runCommand(project.cwd, [
    "kicad-cli",
    "pcb",
    "export",
    "pdf",
    "--output",
    path.join(project.buildDir, "pcb_layout.pdf"),
    "--layers",
    pcbPdfLayers.join(","),
    "--black-and-white",
    "--crossout-DNP-footprints-on-fab-layers",
    "--sketch-DNP-footprints-on-fab-layers",
    "--include-border-title",
    "--drill-shape-opt",
    "2",
    "--mode-multipage",
    project.pcbFile,
  ]);
}

function rawPositionsFile(project: Project) {
  return path.join(project.buildDir, "positions_raw.csv");
}

function generateRawPositions(project: Project) {
  runCommand(project.cwd, [
    "kicad-cli",
    "pcb",
    "export",
    "pos",
    "--output",
    rawPositionsFile(project),
    "--format",
    "csv",
    "--units",
    "mm",
    "--side",
    "both",
    "--exclude-dnp",
    "--use-drill-file-origin",
    project.pcbFile,
  ]);
}

async function generatePlacementCsv(project: Project) {
  const headerMap: Record<string, string> = {
    Ref: "Designator",
    PosX: "Mid X",
    PosY: "Mid Y",
    Rot: "Rotation",
    Side: "Layer",
  };

  const text = await Bun.file(rawPositionsFile(project)).text();
  const [header, ...rows] = text.trim().split("\n");
  if (!header) {
    throw new Error("Raw positions file is empty: " + rawPositionsFile(project));
  }
  const convertedHeader = header
    .split(",")
    .map((column) => headerMap[column] ?? column)
    .join(",");

  const output = [convertedHeader, ...rows].join("\n") + "\n";
  await Bun.write(path.join(project.buildDir, "positions_JLCPCB.csv"), output);
}

function generateStepModel(project: Project) {
  runCommand(project.cwd, [
    "kicad-cli",
    "pcb",
    "export",
    "step",
    "--output",
    path.join(project.buildDir, "board.step"),
    "--force",
    "--subst-models",
    "--no-dnp",
    project.pcbFile,
  ]);
}

function generateRender(project: Project, side: "top" | "bottom") {
  runCommand(project.cwd, [
    "kicad-cli",
    "pcb",
    "render",
    "--output",
    path.join(project.buildDir, `${side}.png`),
    "--width",
    "1280",
    "--height",
    "720",
    "--side",
    side,
    "--background",
    "transparent",
    "--quality",
    "basic",
    "--preset",
    "follow_pcb_editor",
    "--light-top",
    "0",
    "--light-bottom",
    "0",
    "--light-side",
    "0.5",
    "--light-camera",
    "0",
    "--light-side-elevation",
    "60",
    project.pcbFile,
  ]);
}

main();
