import { useState } from 'react';

type MaterialKind = 'steel' | 'concrete';
type Material = {
  name: string; kind: MaterialKind; E_MPa: number; density_kg_m3: number;
  poisson: number; fy_MPa?: number; fu_MPa?: number; fc_MPa?: number; alpha_per_C?: number;
};

const presets: Material[] = [
  { name: 'فولاد نمونه S240', kind: 'steel', E_MPa: 200000, density_kg_m3: 7850, poisson: 0.3, fy_MPa: 240, fu_MPa: 360 },
  { name: 'فولاد نمونه S345', kind: 'steel', E_MPa: 200000, density_kg_m3: 7850, poisson: 0.3, fy_MPa: 345, fu_MPa: 450 },
  { name: 'بتن نمونه C25', kind: 'concrete', E_MPa: 25000, density_kg_m3: 2400, poisson: 0.2, fc_MPa: 25 },
  { name: 'بتن نمونه C30', kind: 'concrete', E_MPa: 27000, density_kg_m3: 2400, poisson: 0.2, fc_MPa: 30 }
];

const fieldStyle: React.CSSProperties = {
  width: '100%', boxSizing: 'border-box', background: '#101d2c', color: '#e8eef6',
  border: '1px solid #34465c', borderRadius: 8, padding: '10px 12px', marginTop: 6
};
const labelStyle: React.CSSProperties = { display: 'block', color: '#b9c8d9', fontSize: 13, marginBottom: 12 };

export default function MaterialsLibrary({ onMaterialsChange }: { onMaterialsChange?: (items: Material[]) => void }) {
  const [kind, setKind] = useState<MaterialKind>('steel');
  const [name, setName] = useState('فولاد سفارشی');
  const [E, setE] = useState(200000);
  const [density, setDensity] = useState(7850);
  const [poisson, setPoisson] = useState(0.3);
  const [fy, setFy] = useState(240);
  const [fu, setFu] = useState(360);
  const [fc, setFc] = useState(25);
  const [alpha, setAlpha] = useState('');
  const [items, setItems] = useState<Material[]>(presets);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  function loadPreset(item: Material) {
    setKind(item.kind); setName(item.name); setE(item.E_MPa); setDensity(item.density_kg_m3);
    setPoisson(item.poisson); setFy(item.fy_MPa ?? 240); setFu(item.fu_MPa ?? 360); setFc(item.fc_MPa ?? 25);
    setAlpha(item.alpha_per_C ? String(item.alpha_per_C) : '');
    setMessage('مشخصات نمونه بارگذاری شد؛ پیش از استفاده با مدارک پروژه تطبیق دهید.');
  }

  async function addMaterial() {
    setBusy(true); setMessage('');
    const material: Material = {
      name, kind, E_MPa: E, density_kg_m3: density, poisson,
      ...(kind === 'steel' ? { fy_MPa: fy, fu_MPa: fu } : { fc_MPa: fc }),
      ...(alpha.trim() ? { alpha_per_C: Number(alpha) } : {})
    };
    try {
      const base = import.meta.env.VITE_API_URL || 'http://localhost:8000';
      const response = await fetch(base + '/api/materials/validate', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(material)
      });
      const data = await response.json();
      if (!response.ok) throw new Error(typeof data.detail === 'string' ? data.detail : 'ورودی مصالح معتبر نیست.');
      setItems(current => { const next = [...current.filter(item => item.name !== material.name), data.material]; onMaterialsChange?.(next); return next; });
      setMessage('مصالح با موفقیت اعتبارسنجی و به فهرست جاری اضافه شد.');
    } catch (error: any) {
      setMessage('ثبت مصالح انجام نشد: ' + error.message + ' — اتصال Backend را بررسی کنید.');
    } finally { setBusy(false); }
  }

  return <section className="panel" style={{ marginTop: 20, padding: 22, color: '#e8eef6' }}>
    <div className="panel-head">
      <div><h2>مدیریت مصالح سازه</h2><small>MATERIAL DEFINITIONS / 1.0.0</small></div>
      <span className="result-pill">USER DEFINED</span>
    </div>
    <p style={{ color: '#9fb0c4', fontSize: 13, lineHeight: 1.8 }}>
      مشخصات مکانیکی و فیزیکی فولاد و بتن را تعریف کنید. مقادیر نمونه صرفاً نقطه شروع قابل ویرایش‌اند و به معنی گرید تأییدشده یا مقدار آیین‌نامه‌ای نیستند.
    </p>
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(220px,1fr))', gap: 20 }}>
      <div>
        <div style={{ display: 'flex', gap: 8, marginBottom: 14 }}>
          <button className={kind === 'steel' ? 'primary-btn' : 'secondary-btn'} onClick={() => { setKind('steel'); setName('فولاد سفارشی'); }}>فولاد</button>
          <button className={kind === 'concrete' ? 'primary-btn' : 'secondary-btn'} onClick={() => { setKind('concrete'); setName('بتن سفارشی'); }}>بتن</button>
        </div>
        <label style={labelStyle}>نام مصالح<input style={fieldStyle} value={name} onChange={e => setName(e.target.value)} /></label>
        <label style={labelStyle}>مدول الاستیسیته E (MPa)<input style={fieldStyle} type="number" min="1" value={E} onChange={e => setE(+e.target.value)} /></label>
        <label style={labelStyle}>چگالی (kg/m³)<input style={fieldStyle} type="number" min="1" value={density} onChange={e => setDensity(+e.target.value)} /></label>
        <label style={labelStyle}>ضریب پواسون<input style={fieldStyle} type="number" min="0.001" max="0.499" step="0.01" value={poisson} onChange={e => setPoisson(+e.target.value)} /></label>
        {kind === 'steel' ? <>
          <label style={labelStyle}>تنش تسلیم Fy (MPa)<input style={fieldStyle} type="number" min="1" value={fy} onChange={e => setFy(+e.target.value)} /></label>
          <label style={labelStyle}>تنش نهایی Fu (MPa)<input style={fieldStyle} type="number" min="1" value={fu} onChange={e => setFu(+e.target.value)} /></label>
        </> : <label style={labelStyle}>مقاومت فشاری مشخصه fc (MPa)<input style={fieldStyle} type="number" min="1" value={fc} onChange={e => setFc(+e.target.value)} /></label>}
        <label style={labelStyle}>ضریب انبساط حرارتی (1/°C، اختیاری)<input style={fieldStyle} type="number" min="0.000000001" step="0.000001" placeholder="مثلاً 0.000012" value={alpha} onChange={e => setAlpha(e.target.value)} /></label>
        <button className="primary-btn full" disabled={busy} onClick={addMaterial}>{busy ? 'در حال اعتبارسنجی…' : 'اعتبارسنجی و افزودن مصالح'}</button>
        {message && <p role="status" style={{ color: message.startsWith('ثبت مصالح') ? '#ffb4a2' : '#73d7c3', fontSize: 13, lineHeight: 1.7 }}>{message}</p>}
      </div>
      <div>
        <h3 style={{ marginTop: 0, color: '#e8eef6' }}>فهرست مصالح جاری ({items.length})</h3>
        <div style={{ display: 'grid', gap: 9 }}>
          {items.map((item, index) => <div key={item.name} style={{ background: '#142235', border: '1px solid #2b4058', borderRadius: 10, padding: 13 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'center' }}>
              <b>{item.name}</b><span style={{ color: '#8fb5c9', fontSize: 11 }}>{item.kind === 'steel' ? 'STEEL' : 'CONCRETE'}</span>
            </div>
            <div style={{ color: '#aebdd0', fontSize: 12, lineHeight: 1.9, marginTop: 7 }}>
              E = {item.E_MPa.toLocaleString()} MPa · ρ = {item.density_kg_m3.toLocaleString()} kg/m³<br />
              {item.kind === 'steel' ? `Fy = ${item.fy_MPa} MPa · Fu = ${item.fu_MPa} MPa` : `fc = ${item.fc_MPa} MPa`}
            </div>
            {index >= presets.length && <button className="secondary-btn" style={{ marginTop: 8 }} onClick={() => setItems(current => { const next = current.filter(entry => entry.name !== item.name); onMaterialsChange?.(next); return next; })}>حذف از فهرست جاری</button>}
          </div>)}
        </div>
        <p style={{ color: '#f0c77a', fontSize: 12, lineHeight: 1.8, marginTop: 14 }}>
          فهرست مصالح در حافظه همین نشست مرورگر نگهداری می‌شود؛ برای استفاده در تحلیل، از بخش تخصیص مصالح و مقاطع به گروه اعضا استفاده کنید.
        </p>
      </div>
    </div>
  </section>;
}
