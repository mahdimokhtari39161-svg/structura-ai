import { useState } from 'react';

type Shape = 'rectangle' | 'i_section';
type Result = { area_mm2:number; Ix_mm4:number; Iy_mm4:number; Zx_mm3:number; Zy_mm3:number; rx_mm:number; ry_mm:number; mass_kg_m:number; self_weight_kN_m:number };

export default function SectionDesigner() {
  const [shape,setShape]=useState<Shape>('i_section');
  const [height,setHeight]=useState(300);
  const [width,setWidth]=useState(150);
  const [tf,setTf]=useState(12);
  const [tw,setTw]=useState(8);
  const [density,setDensity]=useState(7850);
  const [result,setResult]=useState<Result|null>(null);
  const [error,setError]=useState('');
  async function calculate(){
    setError('');
    const payload=shape==='rectangle'
      ? {shape,width_mm:width,height_mm:height,density_kg_m3:density}
      : {shape,height_mm:height,flange_width_mm:width,flange_thickness_mm:tf,web_thickness_mm:tw,density_kg_m3:density};
    try{
      const base=import.meta.env.VITE_API_URL||'http://localhost:8000';
      const response=await fetch(base+'/api/sections/compute',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});
      const data=await response.json();
      if(!response.ok) throw new Error(data.detail||'Section calculation failed');
      setResult(data);
    }catch(e:any){setError('محاسبه انجام نشد: '+e.message+' — دسترسی Backend را بررسی کنید.');}
  }
  return <section className="panel section-designer">
    <div className="panel-head"><div><h2>کتابخانه و محاسبه مقاطع</h2><small>PARAMETRIC SECTION PROPERTIES</small></div><span className="result-pill">PRELIMINARY</span></div>
    <div className="section-grid">
      <div>
        <div className="section-fields">
          <label>نوع مقطع<select value={shape} onChange={e=>{setShape(e.target.value as Shape);setResult(null);}}><option value="i_section">I شکل متقارن</option><option value="rectangle">مستطیلی توپر</option></select></label>
          <label>ارتفاع کل h (mm)<input type="number" min="1" value={height} onChange={e=>setHeight(+e.target.value)}/></label>
          <label>{shape==='rectangle'?'عرض b (mm)':'عرض بال b (mm)'}<input type="number" min="1" value={width} onChange={e=>setWidth(+e.target.value)}/></label>
          {shape==='i_section'&&<><label>ضخامت بال tf (mm)<input type="number" min="1" value={tf} onChange={e=>setTf(+e.target.value)}/></label><label>ضخامت جان tw (mm)<input type="number" min="1" value={tw} onChange={e=>setTw(+e.target.value)}/></label></>}
          <label>چگالی (kg/m³)<input type="number" min="1" value={density} onChange={e=>setDensity(+e.target.value)}/></label>
        </div>
        <button className="primary-btn section-calc-btn" onClick={calculate}>محاسبه مشخصات مقطع</button>
        {error&&<p className="section-warning">{error}</p>}
      </div>
      <div>
        {result?<div className="section-results">
          <div className="section-result"><small>مساحت A</small><b>{result.area_mm2.toFixed(2)} mm²</b></div>
          <div className="section-result"><small>ممان اینرسی Ix</small><b>{result.Ix_mm4.toExponential(4)} mm⁴</b></div>
          <div className="section-result"><small>ممان اینرسی Iy</small><b>{result.Iy_mm4.toExponential(4)} mm⁴</b></div>
          <div className="section-result"><small>مدول مقطع Zx</small><b>{result.Zx_mm3.toExponential(4)} mm³</b></div>
          <div className="section-result"><small>مدول مقطع Zy</small><b>{result.Zy_mm3.toExponential(4)} mm³</b></div>
          <div className="section-result"><small>شعاع ژیراسیون rx / ry</small><b>{result.rx_mm.toFixed(2)} / {result.ry_mm.toFixed(2)} mm</b></div>
          <div className="section-result"><small>جرم واحد طول</small><b>{result.mass_kg_m.toFixed(3)} kg/m</b></div>
          <div className="section-result"><small>وزن خودی تقریبی</small><b>{result.self_weight_kN_m.toFixed(4)} kN/m</b></div>
        </div>:<div className="empty-results">ابعاد مقطع را وارد کنید و محاسبه را اجرا کنید.</div>}
        <p className="section-warning">این ابزار مقطع هندسی ایده‌آل با گوشه‌های تیز را محاسبه می‌کند. Zx و Zy مدول الاستیک حول محورهای اصلی و rx و ry شعاع ژیراسیون هندسی‌اند. شعاع گوشه‌ها، سوراخ‌ها، تلرانس ساخت، مدول پلاستیک، طبقه‌بندی فشردگی و کنترل مقاومت آیین‌نامه‌ای لحاظ نشده‌اند. مقادیر را با جدول سازنده یا استاندارد مقاطع تطبیق دهید.</p>
      </div>
    </div>
  </section>;
}
