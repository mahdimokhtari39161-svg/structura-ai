# Structura AI
**Unified Structural Engineering Platform — MVP**\n\nCurrent API version: `0.7.0` (frontend preview `1.0.0`).

A modular engineering workspace for structural modeling, analysis, design workflows and drawing exchange.

## MVP scope
- Parametric 2D frame model (bays, stories, geometry, material properties)
- Interactive 3D preview with undeformed ghost model and amplified nodal-deformation overlay after analysis\n- User-adjustable deformation display scale (visual amplification only; does not alter solver results)\n- Cubic Hermite interpolation of member deformation using nodal translations and rotations\n- Select members by clicking the 3D view and color-map members by axial force, shear or bending moment magnitude
- Linear-elastic 2D frame solver (Euler–Bernoulli frame elements, 3 DOF/node)
- Independent global support restraints for `ux`, `uy` and `rz` (fixed, pinned and roller configurations can be represented)\n- Nodal point loads and uniform member loads in local member axes (`qx`, `qy`)\n- Displacement, support-reaction and member end-force results\n- 21-station local-axis axial-force (N), shear-force (V) and bending-moment (M) diagrams per member\n- Analytical cantilever benchmarks for tip-load and uniform-load cases\n- Pinned-roller beam benchmark with reaction equilibrium checks\n- Cantilever uniform-load endpoint checks for shear and bending-moment diagrams
- Parametric geometric-property calculator for idealized rectangular and symmetric I-sections (A, Ix, Iy, elastic section moduli, radii of gyration, mass and self-weight)\n- User-defined steel and concrete material validation (E, density, Poisson ratio, steel Fy/Fu, concrete fc, optional thermal expansion)
- Manufacturer-source-traced starter catalog: IPE 200/300, HE 200 A/B and UPE 200 with dimensions, area, inertias and mass
- Symmetric IPE/HE profiles can be selected for beam/column groups and supply A and strong-axis I to the solver; UPE 200 is catalog-only until asymmetric-section coupling is implemented
- Member-group material and section-property assignment for beams and columns; per-member E/A/I overrides are passed to the frame solver with SI unit conversion\n- Editable starter material presets clearly marked as illustrative; material list is session-only; beam/column group assignments are used in analysis when a validated material is selected\n- JSON project export/import
- Engineering assumptions and limitations shown in the UI

## Architecture
- Frontend: React + TypeScript + Vite + Three.js
- Backend: Python + FastAPI + NumPy
- API: JSON over HTTP
- Planned integrations: CSI OAPI (SAP2000/ETABS), IFC/Revit, DXF, Rhino/Grasshopper

## Run locally
### Backend
```bash
cd backend
python -m venv .venv
# Windows: .venv\Scripts\activate
# macOS/Linux: source .venv/bin/activate
pip install -r requirements.txt
uvicorn main:app --reload --port 8000
```

### Frontend
```bash
npm install
npm run dev
```

### Solver benchmark tests
```bash
cd backend
pip install -r requirements.txt
pytest -q
```
The CI pipeline includes analytical cantilever-beam benchmarks, pinned-roller reaction checks, parametric section-property tests, and source/catalogue data checks. Catalog data is a small curated starter set, not a complete design database.
Set `VITE_API_URL=http://localhost:8000` if the API is hosted elsewhere.

## Important engineering notice
The solver is an educational/research MVP for linear-elastic 2D frame analysis. It is not a code-compliant design engine and must not be used as the sole basis for construction or safety decisions. Independent verification, validation against benchmark problems, applicable codes and review by a qualified structural engineer are required.

## Roadmap
1. Verify solver against published benchmark cases.
2. Add named load cases and combinations, member releases and stability checks.\n   Uniform local-axis member loads and independent support restraints are now supported in the 2D frame solver.
3. Expand the source-traced section catalog (current seed includes five sections), validate more section families and add individual-member assignment.\n4. Add code-specific member resistance checks with benchmark verification.
4. Add IFC/DXF import/export and CSI OAPI adapters.
5. Add geotechnical and nonlinear analysis through validated specialist engines.
