import { useMemo, useState } from 'react';
import { Activity, Box, Building2, Cable, ChevronDown, CircleHelp, Download, FilePlus2, FolderOpen, Layers3, Play, Plus, Settings2, ShieldCheck, SlidersHorizontal, Sparkles, TriangleAlert } from 'lucide-react';
import * as THREE from 'three';
import SectionDesigner from './SectionDesigner';
import MaterialsLibrary from './MaterialsLibrary';
import MemberAssignments, { type AssignmentGroup } from './MemberAssignments';
import SteelMemberCheck from './SteelMemberCheck';

type Node2D = { id: number; x: number; y: number };
type Member = { id: number; i: number; j: number; kind: 'column' | 'beam' };
type MaterialRecord = { name: string; kind: 'steel' | 'concrete'; E_MPa: number; density_kg_m3: number; poisson: number; fy_MPa?: number; fu_MPa?: number; fc_MPa?: number; alpha_per_C?: number };
type Model = { nodes: Node2D[]; members: Member[]; supports: number[]; restraints: { node: number; ux: boolean; uy: boolean; rz: boolean }[]; loads: { node: number; fx: number; fy: number; mz: number }[]; member_loads: { member: number; qx?: number; qy?: number }[] };

const initialModel = (): Model => {
  const nodes: Node2D[] = [];
  const members: Member[] = [];
  const bays = 3, stories = 3, span = 5, height = 3.2;
  for (let s = 0; s <= stories; s++) for (let b = 0; b <= bays; b++) nodes.push({ id: nodes.length, x: b * span, y: s * height });
  for (let s = 0; s < stories; s++) for (let b = 0; b <= bays; b++) {
    const i = s * (bays + 1) + b; members.push({ id: members.length, i, j: i + bays + 1, kind: 'column' });
  }
  for (let s = 1; s <= stories; s++) for (let b = 0; b < bays; b++) {
    const i = s * (bays + 1) + b; members.push({ id: members.length, i, j: i + 1, kind: 'beam' });
  }
  const supports = Array.from({ length: bays + 1 }, (_, i) => i);
  const loads = Array.from({ length: bays + 1 }, (_, i) => ({ node: stories * (bays + 1) + i, fx: i === bays ? 12 : 0, fy: -18, mz: 0 }));
  return { nodes, members, supports: [], restraints: supports.map(node => ({ node, ux: true, uy: true, rz: true })), loads, member_loads: [] };
};

function ForcePlot({ title, values, unit }: { title: string; values: number[]; unit: string }) {
  const maxAbs = Math.max(1e-12, ...values.map(v => Math.abs(v)));
  const points = values.map((v, i) => {
    const x = 12 + (i / Math.max(1, values.length - 1)) * 456;
    const y = 62 - (v / maxAbs) * 46;
    return `${x},${y}`;
  }).join(' ');
  return <div className="force-plot">
    <div className="force-plot-head"><b>{title}</b><span>حداکثر قدرمطلق: {maxAbs.toPrecision(4)} {unit}</span></div>
    <svg viewBox="0 0 480 82" role="img" aria-label={title}>
      <line x1="12" y1="62" x2="468" y2="62" stroke="#53677e" strokeDasharray="4 4"/>
      <polyline points={points} fill="none" stroke="#48c8b0" strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round"/>
    </svg>
    <div className="force-plot-foot"><span>ابتدای عضو</span><span>انتهای عضو</span></div>
  </div>;
}

function Scene({ model, result, deformationScale, selectedMember, diagramMode, onSelectMember }: { model: Model; result: any; deformationScale: number; selectedMember: number | null; diagramMode: 'N' | 'V' | 'M'; onSelectMember: (id: number) => void }) {
  const view = useMemo(() => {
    const s = new THREE.Scene(); s.background = new THREE.Color('#111d2d');
    const xs = model.nodes.map(n => n.x), ys = model.nodes.map(n => n.y);
    const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
    const width = Math.max(1, maxX - minX), centerX = (minX + maxX) / 2, centerY = (minY + maxY) / 2;
    const camera = new THREE.PerspectiveCamera(38, 1.8, 0.1, 2000);
    const distance = Math.max(width, maxY-minY, 1) * 2.5 + 8;
    camera.position.set(centerX + distance*.65, centerY + distance*.5, distance); camera.lookAt(centerX, centerY, 0);
    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2)); renderer.setSize(900, 520, false);
    s.add(new THREE.AmbientLight(0xffffff, 1.5));
    const light = new THREE.DirectionalLight(0xffffff, 2); light.position.set(centerX+10, centerY+20, 12); s.add(light);
    const displacementMap = new Map<number, { ux:number; uy:number; rz:number }>();
    (result?.displacements || []).forEach((d:any)=>displacementMap.set(d.node,{ux:d.ux,uy:d.uy,rz:d.rz}));
    const maxD = Math.max(0,...Array.from(displacementMap.values()).map(d=>Math.hypot(d.ux,d.uy)));
    const amp = maxD>1e-12 ? deformationScale : 1;
    const ghostMat = new THREE.MeshStandardMaterial({color:'#647b96',transparent:true,opacity:result?.22:.9});
    const forceByMember = new Map<number,number>();
    (result?.member_forces||[]).forEach((item:any)=>{
      forceByMember.set(item.member,Math.max(0,...(item.force_diagram||[]).map((p:any)=>Math.abs(Number(p[diagramMode])||0))));
    });
    const forceMax = Math.max(1e-12,...Array.from(forceByMember.values()));
    const nodeById = new Map(model.nodes.map(n=>[n.id,n]));
    model.members.forEach(m=>{
      const na=nodeById.get(m.i)!, nb=nodeById.get(m.j)!;
      if(result){
        const a=new THREE.Vector3(na.x,na.y,0), b=new THREE.Vector3(nb.x,nb.y,0), dir=new THREE.Vector3().subVectors(b,a);
        const ghost=new THREE.Mesh(new THREE.CylinderGeometry(.04,.04,Math.max(dir.length(),.001),8),ghostMat);
        ghost.position.copy(a).add(b).multiplyScalar(.5); ghost.quaternion.setFromUnitVectors(new THREE.Vector3(0,1,0),dir.normalize()); s.add(ghost);
      }
      const da=displacementMap.get(na.id)||{ux:0,uy:0,rz:0}, db=displacementMap.get(nb.id)||{ux:0,uy:0,rz:0};
      const dx=nb.x-na.x,dy=nb.y-na.y,L=Math.hypot(dx,dy),co=dx/L,si=dy/L;
      const u1=co*da.ux+si*da.uy,v1=-si*da.ux+co*da.uy,u2=co*db.ux+si*db.uy,v2=-si*db.ux+co*db.uy;
      const pts:THREE.Vector3[]=[];
      for(let k=0;k<=24;k++){
        const r=k/24,r2=r*r,r3=r2*r;
        const axial=(1-r)*u1+r*u2;
        const transverse=(1-3*r2+2*r3)*v1+L*(r-2*r2+r3)*da.rz+(3*r2-2*r3)*v2+L*(-r2+r3)*db.rz;
        const gu=axial*co-transverse*si,gv=axial*si+transverse*co;
        pts.push(new THREE.Vector3(na.x+gu*amp,na.y+gv*amp,.09));
      }
      const curve=new THREE.CatmullRomCurve3(pts);
      const color=result?new THREE.Color().setHSL(.62-.62*(forceByMember.get(m.id)||0)/forceMax,.78,.52):new THREE.Color('#8ba6c7');
      if(selectedMember===m.id&&result) color.set('#ffd166');
      const mesh=new THREE.Mesh(new THREE.TubeGeometry(curve,48,result?.075:.06,8,false),new THREE.MeshStandardMaterial({color,metalness:.22,roughness:.42}));
      mesh.userData.memberId=m.id; s.add(mesh);
    });
    model.nodes.forEach(n=>{
      if(result){const ghost=new THREE.Mesh(new THREE.SphereGeometry(.065,8,8),ghostMat);ghost.position.set(n.x,n.y,0);s.add(ghost);}
      const d=displacementMap.get(n.id)||{ux:0,uy:0,rz:0};
      const point=new THREE.Mesh(new THREE.SphereGeometry(.095,10,10),new THREE.MeshStandardMaterial({color:result?'#f2b66d':'#8ba6c7'}));
      point.position.set(n.x+d.ux*amp,n.y+d.uy*amp,.1);s.add(point);
    });
    const grid=new THREE.GridHelper(Math.max(width,20)*2,32,'#34465c','#26364a');grid.position.set(centerX,minY,0);s.add(grid);
    renderer.render(s,camera);return {canvas:renderer.domElement,scene:s,camera};
  },[model,result,deformationScale,selectedMember,diagramMode]);
  function pickMember(event: React.MouseEvent<HTMLDivElement>){
    if(!result)return;
    const rect=event.currentTarget.getBoundingClientRect();
    const pointer=new THREE.Vector2(((event.clientX-rect.left)/rect.width)*2-1,-((event.clientY-rect.top)/rect.height)*2+1);
    const ray=new THREE.Raycaster();ray.setFromCamera(pointer,view.camera);
    const hit=ray.intersectObjects(view.scene.children,true).find(item=>Number.isInteger(item.object.userData.memberId));
    if(hit)onSelectMember(hit.object.userData.memberId);
  }
  return <div className="scene" onClick={pickMember} ref={el=>{if(el&&view.canvas&&!el.contains(view.canvas)){el.innerHTML='';el.appendChild(view.canvas);}}}/>;
}

export default function App() {
  const [model, setModel] = useState<Model>(initialModel);
  const [materials, setMaterials] = useState<MaterialRecord[]>([]);
  const [beamAssignment, setBeamAssignment] = useState<AssignmentGroup>({ materialName: '', areaMm2: 15000, inertiaMm4: 80000000, sectionDesignation: '' });
  const [columnAssignment, setColumnAssignment] = useState<AssignmentGroup>({ materialName: '', areaMm2: 20000, inertiaMm4: 120000000, sectionDesignation: '' });
  const [bays, setBays] = useState(3);
  const [stories, setStories] = useState(3);
  const [span, setSpan] = useState(5);
  const [height, setHeight] = useState(3.2);
  const [uniformBeamLoad, setUniformBeamLoad] = useState(0);
  const [baseSupport, setBaseSupport] = useState<'fixed' | 'pinned'>('fixed');
  const [result, setResult] = useState<any>(null);
  const [selectedMember, setSelectedMember] = useState<number | null>(null);
  const [deformationScale, setDeformationScale] = useState(50);
  const [diagramMode, setDiagramMode] = useState<'N' | 'V' | 'M'>('M');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('مدل نمونه آماده است. هندسه را تنظیم و تحلیل را اجرا کنید.');

  function buildModel() {
    const nodes: Node2D[] = [], members: Member[] = [];
    for (let s = 0; s <= stories; s++) for (let b = 0; b <= bays; b++) nodes.push({ id: nodes.length, x: b * span, y: s * height });
    for (let s = 0; s < stories; s++) for (let b = 0; b <= bays; b++) { const i = s * (bays + 1) + b; members.push({ id: members.length, i, j: i + bays + 1, kind: 'column' }); }
    for (let s = 1; s <= stories; s++) for (let b = 0; b < bays; b++) { const i = s * (bays + 1) + b; members.push({ id: members.length, i, j: i + 1, kind: 'beam' }); }
    const supports = Array.from({ length: bays + 1 }, (_, i) => i);
    const loads = Array.from({ length: bays + 1 }, (_, i) => ({ node: stories * (bays + 1) + i, fx: i === bays ? 12 : 0, fy: -18, mz: 0 }));
    setModel({ nodes, members, supports: [], restraints: supports.map(node => ({ node, ux: true, uy: true, rz: baseSupport === 'fixed' })), loads, member_loads: members.filter(m => m.kind === 'beam' && uniformBeamLoad !== 0).map(m => ({ member: m.id, qy: -Math.abs(uniformBeamLoad) })) }); setResult(null); setNotice('هندسه جدید ساخته شد؛ هنوز تحلیل نشده است.');
  }

  async function analyze() {
    setBusy(true); setNotice('در حال ارسال مدل به موتور تحلیل…');
    try {
      const base = import.meta.env.VITE_API_URL || 'http://localhost:8000';
      const response = await fetch(base + '/api/solve', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ model, properties: { E: 200000000, A_column: 0.02, I_column: 0.00012, A_beam: 0.015, I_beam: 0.00008 }, member_properties: model.members.map(member => { const group = member.kind === 'beam' ? beamAssignment : columnAssignment; const material = materials.find(item => item.name === group.materialName); return material ? { member_id: member.id, material_name: material.name, section_name: group.sectionDesignation || 'مقطع سفارشی', E_Pa: material.E_MPa * 1e6, A_m2: group.areaMm2 * 1e-6, I_m4: group.inertiaMm4 * 1e-12 } : null; }).filter(Boolean) }) });
      if (!response.ok) throw new Error((await response.json()).detail || 'API error');
      const data = await response.json(); setResult(data); setNotice('تحلیل خطی با موفقیت انجام شد. نتایج نیازمند کنترل مستقل هستند.');
    } catch (e: any) { setNotice('موتور تحلیل در دسترس نیست: ' + e.message + ' — ابتدا Backend را طبق README اجرا کنید.'); }
    finally { setBusy(false); }
  }

  function exportProject() {
    const blob = new Blob([JSON.stringify({ app: 'Structura AI', version: '1.1.0', model, materials, beamAssignment, columnAssignment }, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob); const a = document.createElement('a'); a.href = url; a.download = 'structura-project.json'; a.click(); URL.revokeObjectURL(url);
  }

  return <div className="app-shell">
    <header className="topbar">
      <div className="brand"><div className="brand-mark"><Layers3 size={23}/></div><div><strong>STRUCTURA <span>AI</span></strong><small>STRUCTURAL ENGINEERING SUITE</small></div></div>
      <div className="top-actions"><span className="cloud-status"><i/> محیط طراحی محلی</span><button className="icon-btn" title="راهنما"><CircleHelp size={18}/></button><div className="avatar">S</div></div>
    </header>
    <div className="workspace">
      <aside className="sidebar">
        <div className="project-label">PROJECT WORKSPACE</div>
        <button className="side-active"><Building2 size={18}/> مدل سازه <ChevronDown size={15}/></button>
        <button><Activity size={18}/> تحلیل و نتایج</button><button><SlidersHorizontal size={18}/> طراحی اعضا</button><button><Cable size={18}/> اتصالات</button><button><Box size={18}/> مدل سه‌بعدی</button><button><Download size={18}/> خروجی و گزارش</button>
        <div className="side-divider"/>
        <div className="project-label">PROJECT</div>
        <div className="project-card"><div className="project-icon"><Building2 size={17}/></div><div><b>قاب نمونه بتنی / فولادی</b><small>مدل تحلیلی · 3D Frame</small></div></div>
        <div className="sidebar-bottom"><ShieldCheck size={17}/> نسخه آزمایشی 1.1.0</div>
      </aside>
      <main className="main">
        <div className="page-heading"><div><div className="eyebrow">STRUCTURAL MODELING / 01</div><h1>مدل‌سازی و تحلیل سازه</h1><p>هندسه قاب را تعریف کنید، مدل سه‌بعدی را بررسی و تحلیل خطی را اجرا کنید.</p></div><div className="heading-actions"><button className="secondary-btn" onClick={exportProject}><Download size={16}/> ذخیره پروژه</button><button className="primary-btn" onClick={buildModel}><FilePlus2 size={16}/> ساخت مدل</button></div></div>
        <div className="metrics">
          <div className="metric"><span>گره‌ها</span><b>{model.nodes.length}</b><small>JOINTS</small></div><div className="metric"><span>اعضای سازه</span><b>{model.members.length}</b><small>FRAME ELEMENTS</small></div><div className="metric"><span>تکیه‌گاه‌ها</span><b>{model.restraints.length}</b><small>RESTRAINTS</small></div><div className="metric"><span>وضعیت تحلیل</span><b className={result ? 'good' : 'pending'}>{result ? 'انجام‌شده' : 'آماده'}</b><small>ANALYSIS</small></div>
        </div>
        <div className="content-grid">
          <section className="panel model-panel"><div className="panel-head"><div><h2>نمای سه‌بعدی مدل</h2><small>3D STRUCTURAL VIEWPORT</small></div><span className="live-tag"><i/> LIVE MODEL</span></div><Scene model={model} result={result} deformationScale={deformationScale} selectedMember={selectedMember} diagramMode={diagramMode} onSelectMember={setSelectedMember}/><div className="viewport-foot"><span><i className="legend-node"/> گره‌ها</span><span><i className="legend-member"/> اعضای قاب</span><span>واحد طول: متر</span>{result && <div className="force-mode-control"><span>رنگ‌بندی بر اساس:</span>{(['N','V','M'] as const).map(mode=><button key={mode} className={diagramMode===mode?'active':''} onClick={()=>setDiagramMode(mode)}>{mode}</button>)}</div>}{result && <label className="deformation-control">ضریب نمایش تغییرشکل: <b>{deformationScale}×</b><input type="range" min="1" max="500" step="1" value={deformationScale} onChange={e=>setDeformationScale(+e.target.value)}/></label>}</div></section>
          <section className="panel controls-panel"><div className="panel-head"><div><h2>پارامترهای هندسی</h2><small>GEOMETRY SETTINGS</small></div><Settings2 size={18}/></div>
            <label>تعداد دهانه‌ها <b>{bays}</b><input type="range" min="1" max="8" value={bays} onChange={e=>setBays(+e.target.value)}/></label>
            <label>تعداد طبقات <b>{stories}</b><input type="range" min="1" max="12" value={stories} onChange={e=>setStories(+e.target.value)}/></label>
            <div className="two-inputs"><label>عرض دهانه (m)<input type="number" min=".5" max="20" step=".5" value={span} onChange={e=>setSpan(+e.target.value)}/></label><label>ارتفاع طبقه (m)<input type="number" min="2" max="6" step=".1" value={height} onChange={e=>setHeight(+e.target.value)}/></label></div>
            <label>نوع تکیه‌گاه پای ستون‌ها<select value={baseSupport} onChange={e=>setBaseSupport(e.target.value as 'fixed' | 'pinned')}><option value="fixed">گیردار (UX, UY, RZ مقید)</option><option value="pinned">مفصلی (UX, UY مقید؛ RZ آزاد)</option></select></label>
            <label>بار گسترده قائم تیرها (kN/m)<input type="number" min="0" max="500" step="1" value={uniformBeamLoad} onChange={e=>setUniformBeamLoad(Math.max(0,+e.target.value))}/></label>
            <div className="settings-note"><SlidersHorizontal size={15}/> بار گسترده به‌صورت یکنواخت و رو به پایین روی تمام تیرها اعمال می‌شود؛ بارگذاری موضعی و ترکیب بار هنوز در نسخه بعدی اضافه می‌شود.</div>
            <button className="primary-btn full" onClick={buildModel}><Plus size={16}/> به‌روزرسانی هندسه</button>
            <button className="analyze-btn" disabled={busy} onClick={analyze}><Play size={16} fill="currentColor"/>{busy ? 'در حال تحلیل…' : 'اجرای تحلیل خطی'}</button>
          </section>
        </div>
        <section className="panel results-panel"><div className="panel-head"><div><h2>خلاصه نتایج تحلیل</h2><small>LINEAR STATIC ANALYSIS</small></div><span className="result-pill">{result ? 'RESULTS AVAILABLE' : 'AWAITING ANALYSIS'}</span></div>
          {result ? <div className="result-grid"><div><small>بیشینه تغییرمکان انتقالی</small><b>{result.max_translation_mm?.toFixed(3)} <em>mm</em></b></div><div><small>بیشینه دوران</small><b>{result.max_rotation_rad?.toExponential(3)} <em>rad</em></b></div><div><small>تعداد درجات آزادی</small><b>{result.dof_count}</b></div><div><small>کنترل حل</small><b className="good">حل عددی انجام شد</b></div></div> : <div className="empty-results"><Activity size={22}/><span>پس از اجرای تحلیل، خلاصه نتایج در این بخش نمایش داده می‌شود.</span></div>}
          {result && result.member_forces?.length > 0 && (() => {
            const chosen = result.member_forces.find((m: any) => m.member === selectedMember) || result.member_forces[0];
            const diagram = chosen.force_diagram || [];
            return <div className="diagrams-section">
              <div className="diagram-toolbar"><b>نمودار نیروهای داخلی عضو</b><label>انتخاب عضو<select value={chosen.member} onChange={e => setSelectedMember(Number(e.target.value))}>{result.member_forces.map((m: any) => <option key={m.member} value={m.member}>عضو {m.member}</option>)}</select></label></div>
              <div className="force-diagrams">
                <ForcePlot title="نیروی محوری N" values={diagram.map((p: any) => p.N)} unit="kN"/>
                <ForcePlot title="نیروی برشی V" values={diagram.map((p: any) => p.V)} unit="kN"/>
                <ForcePlot title="لنگر خمشی M" values={diagram.map((p: any) => p.M)} unit="kN·m"/>
              </div>
              <p className="diagram-note">نمودارها در محورهای محلی عضو و بر اساس تعادل قطعه سمت چپ محاسبه شده‌اند. مقیاس نمایش خودکار است؛ قرارداد علامت و واحدها را با مدل کنترل کنید.</p>
            </div>;
          })()}
          <div className="notice"><TriangleAlert size={17}/><span>{notice}<br/><b>محدودیت نسخه:</b> تحلیل فعلی خطی و دوبعدی است؛ طراحی آیین‌نامه‌ای، پایداری، اثرات مرتبه دوم و تأیید اجرایی هنوز پیاده‌سازی نشده‌اند.</span></div>
        </section>
        <MaterialsLibrary onMaterialsChange={setMaterials} />
        <MemberAssignments materials={materials} beam={beamAssignment} column={columnAssignment} onBeamChange={setBeamAssignment} onColumnChange={setColumnAssignment} />
        <SteelMemberCheck materials={materials} />
        <SectionDesigner />
        <footer>STRUCTURA AI · ENGINEERING PREVIEW <span>DESIGNED FOR VERIFIED ENGINEERING WORKFLOWS</span></footer>
      </main>
    </div>
  </div>;
}