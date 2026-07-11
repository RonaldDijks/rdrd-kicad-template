# RDRD's KiCad Template

A project template for [KiCad](https://www.kicad.org/) that serves as a starting point for new PCB designs. It comes with a preconfigured project and a build script that generates all fabrication outputs — tuned for ordering and assembly at JLCPCB — with a single command.

## Contents

- `Template.kicad_pro` / `Template.kicad_sch` / `Template.kicad_pcb` — the KiCad project, schematic, and board files.
- `lib/rdrd-kicad-library` — the [RDRD KiCad library](https://github.com/ronalddijks/rdrd-kicad-library) (symbols, footprints, and 3D models) as a git submodule.
- `meta/info.html` — template metadata, so KiCad can offer this repository as a project template.
- `build.ts` — build script that exports all fabrication files via `kicad-cli`.

## Using the template

Copy (or clone) this repository into your KiCad template directory, or point KiCad at it via **Preferences → Configure Paths → KICAD_USER_TEMPLATE_DIR**. Then create a new project with **File → New Project from Template**.

Alternatively, just clone the repository and rename the `Template.*` files to your project name.

When cloning, pass `--recurse-submodules` so the library comes along, or run `git submodule update --init --recursive` in an existing checkout. See the [library's readme](lib/rdrd-kicad-library/readme.md) for how to register it in KiCad and pin it to a new revision.

## Building fabrication outputs

Requirements:

- [Bun](https://bun.sh/)
- [KiCad](https://www.kicad.org/) with `kicad-cli` on your `PATH`

Run the build from the project root:

```bash
bun build.ts
```

The script locates the `.kicad_pro` file automatically (the project files can have any name, as long as there is only one project in the directory) and writes everything to the `build/` directory:

| Output | Description |
| --- | --- |
| `schematic.pdf` | Schematic as PDF |
| `pcb_layout.pdf` | Multi-page black-and-white PCB layout PDF |
| `gerbers/`, `gerbers.zip` | Gerber and Excellon drill files, plus a zip ready for upload |
| `bom_JLCPCB.csv` | Bill of materials in JLCPCB format |
| `positions_JLCPCB.csv` | Component placement file with JLCPCB column names |
| `board.step` | 3D STEP model of the assembled board |
| `top.png`, `bottom.png` | Raytraced renders of both board sides |
| `*-erc.rpt`, `*-drc.rpt` | Electrical and design rule check reports |

The build runs ERC and DRC first (including schematic parity) and fails on any warning or violation, so the generated outputs always match a clean design. Inner copper layers are detected from the board file automatically, so the script works for boards with any layer count.

Pass `--checks-only` to run just the ERC/DRC checks (and skip the fabrication outputs), which is what CI uses on every push and pull request to `main`:

```bash
bun build.ts --checks-only
```

## License

© 2026 RDRD
