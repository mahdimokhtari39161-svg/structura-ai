import { useEffect, useMemo, useState } from 'react';
import type { CSSProperties } from 'react';

type Material = { name: string; kind: 'steel' | 'concrete'; E_MPa: number };
type Section = {
  id: string; designation: string; family: string; mass_kg_m: number;
  depth_mm: number; width_mm: number; web_thickness_mm: number;
  flange_thickness_mm: number; area_mm2: number; Ix_mm4: number; Iy_mm4: number;
  analysis_ready: boolean; analysis_note: string; source_name: string; source_url: string;
};
export type AssignmentGroup = {
  materialName: string; areaMm2: number; inertiaMm4: number; sectionDesignation: string;
};
type Props = {
  materials: Material[]; beam: AssignmentGroup; column: AssignmentGroup;
  onBeamChange: (value: AssignmentGroup) => void; onColumnChange: (value: AssignmentGroup) => void;
};

const input: CSSProperties = {
  width: '100%', boxSizing: 'border-box', background: '#101d2c', color: '#e8eef6',
  border: '1px solid #34465c', borderRadius: 8, padding: '9px 10px', marginTop: 5
};
const label: CSSProperties = { display: 'block', color: '#b9c8d9', fontSize: 12, marginBottom: 10 };

function GroupEditor({ title, value, materials, sections, onChange }: {
  title: string; value: AssignmentGroup; materials: Material[]; sections: Section[];
  onChange: (v: AssignmentGroup) => void;
}) {
  const selectedSection = sections.find(section => section.designation === value.sectionDesignation);
  return <div style={{ background: '#142235', border: '1px solid #2b4058', borderRadius: 10, padding: 14 }}>
    <h3 style={{ marginTop: 0 }}>{title}</h3>
    <label style={label}>مصالح
      <select style={input} value={value.materialName} onChange={e => onChange({ ...value, materialName: e.target.value })}>
        <option value="">استفاده از خواص عمومی قدیمی حل‌گر</option>
        {materials.map(m => <option key={m.name} value={m.name}>{m.name} · E={m.E_MPa.toLocaleString()} MPa</option>)}
      </select>
    </label>
    <label style={label}>مقطع استاندارد
      <select style={input} value={value.sectionDesignation} onChange={e => {
        const section = sections.find(item => item.designation === e.target.value);
        if (section && section.analysis_ready) {
          onChange({ ...value, sectionDesignation: section.designation, areaMm2: section.area_mm2, inertiaMm4: section.Ix_mm4 });
        } else {
          onChange({ ...value, sectionDesignation: '' });
        }
      }}>
        <option value="">مقطع سفارشی / ورود دستی</option>
        {sections.filter(section => section.analysis_ready).map(section =>
          <option key={section.id} value={section.designation}>{section.designation} · {section.mass_kg_m} kg/m</option>
        )}
      </select>
    </label>
    {selectedSection && <div style={{ color: '#8fd8c9', fontSize: 11, lineHeight: 1.8, marginBottom: 10 }}>
      ابعاد مرجع: h={selectedSection.depth_mm} mm، b={selectedSection.width_mm} mm، tw={selectedSection.web_thickness_mm} mm، tf={selectedSection.flange_thickness_mm} mm.
      <br/>Ix={selectedSection.Ix_mm4.toLocaleString()} mm⁴ · Iy={selectedSection.Iy_mm4.toLocaleString()} mm⁴
      <br/><a href={selectedSection.source_url} target="_blank" rel="noreferrer" style={{ color: '#8fd8c9' }}>مشاهده منبع ابعاد و مشخصات</a>
    </div>}
    <label style={label}>مساحت مقطع A (mm²)
      <input style={input} type="number" min="0.001" value={value.areaMm2} onChange={e => onChange({ ...value, areaMm2: Number(e.target.value), sectionDesignation: '' })}/>
    </label>
    <label style={label}>ممان اینرسی خمشی I (mm⁴)
      <input style={input} type="number" min="0.001" value={value.inertiaMm4} onChange={e => onChange({ ...value, inertiaMm4: Number(e.target.value), sectionDesignation: '' })}/>
    </label>
    <p style={{ color: '#91a6bb', fontSize: 11, lineHeight: 1.7, marginBottom: 0 }}>
      این تخصیص برای تمام {title === 'تخصیص تیرها' ? 'تیرها' : 'ستون‌ها'}ی مدل اعمال می‌شود. در مقاطع استاندارد متقارن، محور قوی فرض شده و جان مقطع باید در صفحه قاب قرار گیرد.
    </p>
  </div>;
}

export default function MemberAssignments(props: Props) {
  const [sections, setSections] = useState<Section[]>([]);
  const [search, setSearch] = useState('');
  const [catalogStatus, setCatalogStatus] = useState('در حال دریافت بانک مقاطع…');

  useEffect(() => {
    let active = true;
    const base = import.meta.env.VITE_API_URL || 'http://localhost:8000';
    fetch(base + '/api/sections/catalog')
      .then(async response => {
        const data = await response.json();
        if (!response.ok) throw new Error(data.detail || 'Catalog request failed');
        if (active) {
          setSections(data.sections || []);
          setCatalogStatus((data.count || 0) + ' مقطع مرجع بارگذاری شد');
        }
      })
      .catch(error => {
        if (active) setCatalogStatus('بانک مقاطع در دسترس نیست: ' + error.message);
      });
    return () => { active = false; };
  }, []);

  const filteredSections = useMemo(() => {
    const term = search.trim().toLocaleLowerCase();
    return sections.filter(section =>
      !term || section.designation.toLocaleLowerCase().includes(term) || section.family.toLocaleLowerCase().includes(term)
    );
  }, [sections, search]);

  return <section className="panel" style={{ marginTop: 20, padding: 22, color: '#e8eef6' }}>
    <div className="panel-head">
      <div><h2>تخصیص مصالح و مقاطع به اعضا</h2><small>MEMBER PROPERTY ASSIGNMENT / 1.1.0</small></div>
      <span className="result-pill">ANALYSIS INPUT</span>
    </div>
    <p style={{ color: '#9fb0c4', fontSize: 13, lineHeight: 1.8 }}>
      مصالح و مشخصات مقطع را جداگانه برای گروه تیرها و ستون‌ها تعیین کنید. با انتخاب پروفیل مرجع، مساحت و ممان اینرسی آن وارد حل‌گر می‌شود.
    </p>
    <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', marginBottom: 12 }}>
      <input aria-label="جست‌وجوی مقطع" style={{ ...input, maxWidth: 280, marginTop: 0 }} placeholder="جست‌وجوی IPE 200، HE 200…" value={search} onChange={e => setSearch(e.target.value)}/>
      <span style={{ color: '#91a6bb', fontSize: 12 }}>{catalogStatus}</span>
    </div>
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(230px,1fr))', gap: 14 }}>
      <GroupEditor title="تخصیص تیرها" value={props.beam} materials={props.materials} sections={filteredSections} onChange={props.onBeamChange}/>
      <GroupEditor title="تخصیص ستون‌ها" value={props.column} materials={props.materials} sections={filteredSections} onChange={props.onColumnChange}/>
    </div>
    <p style={{ color: '#f0c77a', fontSize: 11, lineHeight: 1.7, marginTop: 12 }}>
      UPE 200 در بانک قابل مشاهده است اما فعلاً قابل تخصیص نیست؛ حل‌گر هنوز خروج از مرکزیت مرکز برش و کوپل محورهای اصلی مقاطع نامتقارن را مدل نمی‌کند.
    </p>
    {!props.materials.length && <p style={{ color: '#f0c77a', fontSize: 12 }}>ابتدا مصالح را در بخش مدیریت مصالح تعریف و اعتبارسنجی کنید. تا آن زمان حل‌گر از خواص عمومی قبلی استفاده می‌کند.</p>}
    <p style={{ color: '#91a6bb', fontSize: 11, lineHeight: 1.7 }}>این مجموعه فقط بانک آغازین و محدود است؛ برای طراحی نهایی، شماره محصول، سازنده، استاندارد و دیتاشیت مقطع خریداری‌شده باید کنترل شود.</p>
  </section>;
}
