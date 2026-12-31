import type { CSSProperties } from 'react';

type Material = { name: string; kind: 'steel' | 'concrete'; E_MPa: number };
export type AssignmentGroup = { materialName: string; areaMm2: number; inertiaMm4: number };
type Props = {
  materials: Material[]; beam: AssignmentGroup; column: AssignmentGroup;
  onBeamChange: (value: AssignmentGroup) => void; onColumnChange: (value: AssignmentGroup) => void;
};
const input: CSSProperties = { width: '100%', boxSizing: 'border-box', background: '#101d2c', color: '#e8eef6', border: '1px solid #34465c', borderRadius: 8, padding: '9px 10px', marginTop: 5 };
const label: CSSProperties = { display: 'block', color: '#b9c8d9', fontSize: 12, marginBottom: 10 };
function GroupEditor({ title, value, materials, onChange }: { title: string; value: AssignmentGroup; materials: Material[]; onChange: (v: AssignmentGroup) => void }) {
  const available = materials;
  return <div style={{ background: '#142235', border: '1px solid #2b4058', borderRadius: 10, padding: 14 }}>
    <h3 style={{ marginTop: 0 }}>{title}</h3>
    <label style={label}>مصالح
      <select style={input} value={value.materialName} onChange={e => onChange({ ...value, materialName: e.target.value })}>
        <option value="">استفاده از خواص عمومی قدیمی حل‌گر</option>
        {available.map(m => <option key={m.name} value={m.name}>{m.name} · E={m.E_MPa.toLocaleString()} MPa</option>)}
      </select>
    </label>
    <label style={label}>مساحت مقطع A (mm²)<input style={input} type="number" min="0.001" value={value.areaMm2} onChange={e => onChange({ ...value, areaMm2: Number(e.target.value) })}/></label>
    <label style={label}>ممان اینرسی خمشی I (mm⁴)<input style={input} type="number" min="0.001" value={value.inertiaMm4} onChange={e => onChange({ ...value, inertiaMm4: Number(e.target.value) })}/></label>
    <p style={{ color: '#91a6bb', fontSize: 11, lineHeight: 1.7, marginBottom: 0 }}>این تخصیص برای تمام {title === 'تخصیص تیرها' ? 'تیرها' : 'ستون‌ها'}ی مدل اعمال می‌شود. A و I را از مقطع واقعی وارد کنید.</p>
  </div>;
}
export default function MemberAssignments(props: Props) {
  return <section className="panel" style={{ marginTop: 20, padding: 22, color: '#e8eef6' }}>
    <div className="panel-head"><div><h2>تخصیص مصالح و مقاطع به اعضا</h2><small>MEMBER PROPERTY ASSIGNMENT / 0.9.0</small></div><span className="result-pill">ANALYSIS INPUT</span></div>
    <p style={{ color: '#9fb0c4', fontSize: 13, lineHeight: 1.8 }}>مصالح و مشخصات مقطع را جداگانه برای گروه تیرها و ستون‌ها تعیین کنید. با انتخاب مصالح، مدول الاستیسیته آن به حل‌گر منتقل می‌شود؛ مساحت و ممان اینرسی باید با واحدهای مشخص‌شده وارد شوند.</p>
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(230px,1fr))', gap: 14 }}>
      <GroupEditor title="تخصیص تیرها" value={props.beam} materials={props.materials} onChange={props.onBeamChange}/>
      <GroupEditor title="تخصیص ستون‌ها" value={props.column} materials={props.materials} onChange={props.onColumnChange}/>
    </div>
    {!props.materials.length && <p style={{ color: '#f0c77a', fontSize: 12 }}>ابتدا مصالح را در بخش مدیریت مصالح تعریف و اعتبارسنجی کنید. تا آن زمان حل‌گر از خواص عمومی قبلی استفاده می‌کند.</p>}
  </section>;
}
