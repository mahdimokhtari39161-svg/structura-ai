import { useEffect, useMemo, useState } from 'react';

type Material = {
  name: string; kind: 'steel' | 'concrete'; E_MPa: number;
  fy_MPa?: number; fu_MPa?: number;
};
type Section = { id: string; designation: string; family: string; analysis_ready: boolean; mass_kg_m: number };
type Props = { materials: Material[] };
type CheckResult = {
  standard: string; design_method: string; section: string; action: 'tension' | 'compression';
  required_axial_kN: number; checks?: Array<{limit_state:string; nominal_strength_kN:number; available_strength_kN:number; utilization:number; status:string}>;
  axis_checks?: Array<{axis:string;r_mm:number;K:number;L_mm:number;KL_over_r:number;Fe_MPa:number;Fcr_MPa:number;available_strength_kN:number}>;
  governing_limit_state?: string; governing_axis?: string; governing_available_strength_kN: number;
  governing_utilization: number; implemented_limit_state_status: string; overall_design_status: string;
  warnings: string[]; not_evaluated: string[];
};

const field: React.CSSProperties = {
  width: '100%', boxSizing: 'border-box', background: '#101d2c', color: '#e8eef6',
  border: '1px solid #34465c', borderRadius: 8, padding: '10px 12px', marginTop: 6
};
const label: React.CSSProperties = { display: 'block', color: '#b9c8d9', fontSize: 12, marginBottom: 11 };
const panel: React.CSSProperties = { background: '#142235', border: '1px solid #2b4058', borderRadius: 10, padding: 14 };

export default function SteelMemberCheck({ materials }: Props) {
  const [sections, setSections] = useState<Section[]>([]);
  const [catalogMessage, setCatalogMessage] = useState('در حال دریافت بانک مقاطع…');
  const [action, setAction] = useState<'tension' | 'compression'>('compression');
  const [sectionName, setSectionName] = useState('');
  const [materialName, setMaterialName] = useState('');
  const [demand, setDemand] = useState(100);
  const [effectiveNetArea, setEffectiveNetArea] = useState('');
  const [kx, setKx] = useState(1);
  const [ky, setKy] = useState(1);
  const [lx, setLx] = useState(3000);
  const [ly, setLy] = useState(3000);
  const [nonslenderConfirmed, setNonslenderConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<CheckResult | null>(null);

  useEffect(() => {
    let active = true;
    const base = import.meta.env.VITE_API_URL || 'http://localhost:8000';
    fetch(base + '/api/sections/catalog?analysis_ready=true')
      .then(async response => {
        const data = await response.json();
        if (!response.ok) throw new Error(data.detail || 'Catalog request failed');
        if (active) {
          setSections(data.sections || []);
          setSectionName((data.sections || [])[0]?.designation || '');
          setCatalogMessage((data.count || 0) + ' مقطع قابل بررسی در مجموعه فعلی');
        }
      })
      .catch(err => { if (active) setCatalogMessage('دریافت بانک مقاطع ناموفق بود: ' + err.message); });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    const firstSteel = materials.find(item => item.kind === 'steel');
    if (!materialName && firstSteel) setMaterialName(firstSteel.name);
  }, [materials, materialName]);

  const steelMaterials = useMemo(() => materials.filter(item => item.kind === 'steel'), [materials]);
  const selectedMaterial = steelMaterials.find(item => item.name === materialName);
  const selectedSection = sections.find(item => item.designation === sectionName);

  async function runCheck() {
    setError('');
    setResult(null);
    if (!selectedMaterial || !selectedSection) {
      setError('ابتدا یک مصالح فولادی اعتبارسنجی‌شده و یک مقطع از بانک انتخاب کنید.');
      return;
    }
    if (selectedMaterial.fy_MPa == null || (action === 'tension' && effectiveNetArea.trim() && selectedMaterial.fu_MPa == null)) {
      setError('مشخصات Fy و در صورت کنترل گسیختگی، Fu مصالح فولادی کامل نیست.');
      return;
    }
    setBusy(true);
    try {
      const base = import.meta.env.VITE_API_URL || 'http://localhost:8000';
      const payload = {
        action,
        section_designation: sectionName,
        E_MPa: selectedMaterial.E_MPa,
        Fy_MPa: selectedMaterial.fy_MPa,
        Fu_MPa: selectedMaterial.fu_MPa,
        required_axial_kN: demand,
        ...(action === 'tension' && effectiveNetArea.trim() ? { effective_net_area_mm2: Number(effectiveNetArea) } : {}),
        ...(action === 'compression' ? {
          Kx: kx, Ky: ky, Lx_mm: lx, Ly_mm: ly,
          nonslender_elements_confirmed: nonslenderConfirmed
        } : {})
      };
      const response = await fetch(base + '/api/design/steel/axial-check', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload)
      });
      const data = await response.json();
      if (!response.ok) throw new Error(typeof data.detail === 'string' ? data.detail : 'بررسی ورودی‌ها ناموفق بود.');
      setResult(data);
    } catch (err: any) {
      setError('محاسبه انجام نشد: ' + err.message);
    } finally {
      setBusy(false);
    }
  }

  const good = result?.implemented_limit_state_status === 'PASS';
  return <section className="panel" style={{ marginTop: 20, padding: 22, color: '#e8eef6' }}>
    <div className="panel-head">
      <div><h2>کنترل محوری اعضای فولادی</h2><small>AISC 360-22 / LRFD · INITIAL IMPLEMENTATION</small></div>
      <span className="result-pill">LIMITED SCOPE</span>
    </div>
    <p style={{ color: '#9fb0c4', fontSize: 13, lineHeight: 1.8 }}>
      بررسی مقدماتی کشش و فشار اعضای فولادی بر اساس AISC 360-22. نیروی موردنیاز را از ترکیب بار مناسب وارد کنید؛ نرم‌افزار در این مرحله ترکیب بار را تولید نمی‌کند.
    </p>
    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 14 }}>
      <button className={action === 'compression' ? 'primary-btn' : 'secondary-btn'} onClick={() => { setAction('compression'); setResult(null); }}>فشار / کمانش ستون</button>
      <button className={action === 'tension' ? 'primary-btn' : 'secondary-btn'} onClick={() => { setAction('tension'); setResult(null); }}>کشش عضو</button>
    </div>
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(210px,1fr))', gap: 14 }}>
      <div style={panel}>
        <label style={label}>مقطع فولادی
          <select style={field} value={sectionName} onChange={e => { setSectionName(e.target.value); setResult(null); }}>
            {sections.map(section => <option key={section.id} value={section.designation}>{section.designation} · {section.mass_kg_m} kg/m</option>)}
          </select>
        </label>
        <label style={label}>مصالح فولادی
          <select style={field} value={materialName} onChange={e => { setMaterialName(e.target.value); setResult(null); }}>
            <option value="">انتخاب مصالح</option>
            {steelMaterials.map(material => <option key={material.name} value={material.name}>{material.name} · Fy {material.fy_MPa} MPa</option>)}
          </select>
        </label>
        <label style={label}>نیروی محوری موردنیاز Pr (kN)
          <input style={field} type="number" min="0.001" step="1" value={demand} onChange={e => setDemand(Number(e.target.value))}/>
        </label>
        <div style={{ color: '#91a6bb', fontSize: 11 }}>{catalogMessage}</div>
      </div>
      <div style={panel}>
        {action === 'tension' ? <>
          <label style={label}>سطح مؤثر خالص Ae (mm²، اختیاری برای کنترل گسیختگی)
            <input style={field} type="number" min="0.001" placeholder="از جزئیات واقعی اتصال وارد شود" value={effectiveNetArea} onChange={e => setEffectiveNetArea(e.target.value)}/>
          </label>
          <p style={{ color: '#f0c77a', fontSize: 12, lineHeight: 1.8 }}>
            اگر Ae وارد نشود، فقط تسلیم سطح ناخالص کنترل می‌شود. Ae را نمی‌توان بدون دانستن سوراخ‌ها، نوع اتصال و اثر برش‌تأخیری حدس زد.
          </p>
        </> : <>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            <label style={label}>طول مهارنشده Lx (mm)
              <input style={field} type="number" min="1" value={lx} onChange={e => setLx(Number(e.target.value))}/>
            </label>
            <label style={label}>ضریب طول مؤثر Kx
              <input style={field} type="number" min="0.01" max="10" step="0.05" value={kx} onChange={e => setKx(Number(e.target.value))}/>
            </label>
            <label style={label}>طول مهارنشده Ly (mm)
              <input style={field} type="number" min="1" value={ly} onChange={e => setLy(Number(e.target.value))}/>
            </label>
            <label style={label}>ضریب طول مؤثر Ky
              <input style={field} type="number" min="0.01" max="10" step="0.05" value={ky} onChange={e => setKy(Number(e.target.value))}/>
            </label>
          </div>
          <label style={{ display: 'flex', gap: 9, alignItems: 'flex-start', color: '#f0c77a', fontSize: 12, lineHeight: 1.7 }}>
            <input type="checkbox" checked={nonslenderConfirmed} onChange={e => setNonslenderConfirmed(e.target.checked)}/>
            من کنترل کرده‌ام که اجزای فشاری مقطع طبق جدول B4.1a غیرلاغر هستند.
          </label>
        </>}
      </div>
    </div>
    <button className="primary-btn full" style={{ marginTop: 14 }} disabled={busy || !selectedMaterial || !selectedSection} onClick={runCheck}>
      {busy ? 'در حال کنترل عضو…' : 'اجرای کنترل AISC 360-22'}
    </button>
    {error && <p role="alert" style={{ color: '#ffb4a2', fontSize: 12, lineHeight: 1.7 }}>{error}</p>}
    {result && <div style={{ ...panel, marginTop: 14 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <b>نتیجه کنترل‌های پیاده‌سازی‌شده</b>
        <span style={{ color: good ? '#73d7c3' : '#ffb4a2', fontWeight: 700 }}>{good ? 'قبول در کنترل‌های حاضر' : 'عدم کفایت در کنترل حاضر'}</span>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(150px,1fr))', gap: 10, marginTop: 12 }}>
        <div><small style={{ color: '#91a6bb' }}>ظرفیت طراحی حاکم</small><div style={{ fontSize: 20, fontWeight: 700 }}>{result.governing_available_strength_kN.toFixed(2)} kN</div></div>
        <div><small style={{ color: '#91a6bb' }}>نسبت تقاضا / ظرفیت</small><div style={{ fontSize: 20, fontWeight: 700 }}>{result.governing_utilization.toFixed(3)}</div></div>
        <div><small style={{ color: '#91a6bb' }}>حالت حاکم</small><div style={{ fontSize: 13, fontWeight: 700 }}>{result.governing_limit_state || ('کمانش حول محور ' + result.governing_axis)}</div></div>
      </div>
      {result.checks?.map(check => <div key={check.limit_state} style={{ borderTop: '1px solid #34465c', marginTop: 10, paddingTop: 9, fontSize: 12 }}>
        <b>{check.limit_state}</b><div>ظرفیت طراحی: {check.available_strength_kN.toFixed(2)} kN · نسبت: {check.utilization.toFixed(3)} · {check.status}</div>
      </div>)}
      {result.axis_checks?.map(check => <div key={check.axis} style={{ borderTop: '1px solid #34465c', marginTop: 10, paddingTop: 9, fontSize: 12 }}>
        <b>محور {check.axis.toUpperCase()}</b><div>r = {check.r_mm.toFixed(2)} mm · KL/r = {check.KL_over_r.toFixed(1)} · Fe = {check.Fe_MPa.toFixed(1)} MPa · Fcr = {check.Fcr_MPa.toFixed(1)} MPa · φPn = {check.available_strength_kN.toFixed(2)} kN</div>
      </div>)}
      <div style={{ marginTop: 13, padding: 10, borderRadius: 8, background: '#332b1d', color: '#f0c77a', fontSize: 12, lineHeight: 1.8 }}>
        <b>این نتیجه تأیید نهایی طراحی نیست.</b> وضعیت کلی: {result.overall_design_status}. کنترل‌های دیگر هنوز کامل نشده‌اند.
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(230px,1fr))', gap: 12, marginTop: 12 }}>
        <div><b style={{ fontSize: 12 }}>هشدارها</b>{result.warnings.map((warning, i) => <p key={i} style={{ color: '#b9c8d9', fontSize: 11, lineHeight: 1.7, margin: '5px 0' }}>• {warning}</p>)}</div>
        <div><b style={{ fontSize: 12 }}>موارد خارج از دامنه</b>{result.not_evaluated.map((item, i) => <p key={i} style={{ color: '#b9c8d9', fontSize: 11, lineHeight: 1.7, margin: '5px 0' }}>• {item}</p>)}</div>
      </div>
    </div>}
    <p style={{ color: '#91a6bb', fontSize: 11, lineHeight: 1.8, marginTop: 12 }}>
      فقط LRFD و فقط حالات حدی اعلام‌شده در نتیجه محاسبه می‌شوند. بارهای موردنیاز باید از تحلیل و ترکیب بار معتبر پروژه گرفته شوند. این بخش جایگزین کنترل کامل AISC و بازبینی مهندس سازه نیست.
    </p>
  </section>;
}
