import {dayLabel,sortRows,statuses,summarize} from './domain.js';

export function download(blob,name) {
  const url=URL.createObjectURL(blob);
  const anchor=document.createElement('a');
  anchor.href=url;
  anchor.download=name;
  anchor.click();
  setTimeout(()=>URL.revokeObjectURL(url),30000);
}
export async function copy(text) {
  await navigator.clipboard.writeText(text);
}
export function whatsapp(text) {
  location.href='https://wa.me/?text='+encodeURIComponent(text);
}
export async function pdf(rows,period) {
  const {jsPDF}=await import('jspdf');
  const doc=new jsPDF({format:'a4'});
  const totals=summarize(rows);
  let page=1;
  let y=0;
  function header() {
    doc.setFillColor('#FFF5F8');doc.rect(0,0,210,40,'F');
    doc.setTextColor('#8F395D');doc.setFont('times','italic');doc.setFontSize(29);doc.text('Agenda Gaby',15,18);
    doc.setTextColor('#49313B');doc.setFont('helvetica','normal');doc.setFontSize(10);
    doc.text(period,15,26);doc.text('Gerado em '+new Date().toLocaleString('pt-BR'),15,33);
    doc.text('Página '+page,195,285,{align:'right'});
    y=49;
  }
  function nextPage() {doc.addPage();page++;header();}
  function heading(day,continued=false) {
    doc.setFillColor('#F9DCE8');doc.roundedRect(15,y-5,180,9,2,2,'F');
    doc.setFont('helvetica','bold');doc.text(dayLabel(day,{day:'2-digit',month:'long',year:'numeric'})+(continued?' (continuação)':''),18,y+1);
    doc.setFont('helvetica','normal');y+=12;
  }
  header();
  doc.text(totals.total+' agendamento(s)  |  '+totals.done+' concluído(s)  |  '+totals.pending+' pendente(s)  |  '+totals.cancelled+' cancelado(s)  |  '+totals.percent+'%',15,y);
  y+=12;
  let previous;
  for (const row of sortRows(rows)) {
    const name=doc.splitTextToSize(row.name||'(sem nome)',121);
    if (row.day!==previous || y+name.length*5>274) {
      if (y+12+name.length*5>274) nextPage();
      heading(row.day,row.day===previous);
    }
    doc.text(row.time,18,y);doc.text(name,37,y);
    doc.setTextColor(row.status==='done'?'#226747':'#743a54');
    doc.text(statuses[row.status],192,y,{align:'right'});doc.setTextColor('#49313B');
    y+=Math.max(8,name.length*5+3);previous=row.day;
  }
  doc.save('Agenda-Gaby.pdf');
}
export async function excel(rows,period) {
  const {default:writeExcelFile}=await import('write-excel-file/browser');
  const header=['Data','Horário','Nome','Situação','Concluído em'].map(value=>({value,fontWeight:'bold',backgroundColor:'#F9DCE8',textColor:'#49313B'}));
  const data=[header,...sortRows(rows).map(row=>{
    const [h,m]=row.time.split(':').map(Number);
    return [
      {value:new Date(row.day+'T00:00:00Z'),format:'dd/mm/yyyy'},
      {value:(h*60+m)/1440,format:'hh:mm'},
      {value:row.name,type:String},
      {value:statuses[row.status]},
      {value:row.completed_at?new Date(row.completed_at).toLocaleString('pt-BR'):''},
    ];
  })];
  const totals=summarize(rows);
  const summary=[['Agenda Gaby',period],['Agendamentos',totals.total],['Concluídos',totals.done],
    ['Pendentes',totals.pending],['Cancelados',totals.cancelled],['Conclusão',totals.percent/100]]
    .map((row,index)=>row.map((value,column)=>({value,...(index===6&&column===1?{format:'0%'}:{})})));
  const file=await writeExcelFile([
    {sheet:'Agenda Gaby',data,stickyRowsCount:1,columns:[16,12,40,16,25].map(width=>({width}))},
    {sheet:'Resumo',data:summary,columns:[{width:24},{width:35}]},
  ]).toBlob();
  download(file,'Agenda-Gaby.xlsx');
}


/** The public message is generated only after the availability check in Availability. */
export function parseStoryMessage(message) {
  const lines=message.split('\n').map(line=>line.trim());
  const heading=lines.shift()||'HORÁRIOS DISPONÍVEIS';
  const days=[],intro=[],ending=[];
  let current=null;
  for(const line of lines) {
    if(!line) continue;
    const date=line.match(/^📅\s*(\d{1,2}\/\d{1,2})$/u);
    if(date){current={date:date[1],times:[]};days.push(current);continue;}
    const time=line.match(/^•\s*(\d{1,2}h(?:\d{2})?)$/u);
    if(time&&current){current.times.push(time[1]);continue;}
    (days.length?ending:intro).push(line);
    current=null;
  }
  if(!days.length||days.some(day=>!day.times.length)) throw new Error('Não há horários válidos para gerar a arte.');
  return {heading:heading.replace(/^[🎄✨]\s*/u,''),days,intro:intro.join(' '),ending:ending.filter(line=>!line.startsWith('Horários sujeitos')).join(' '),warning:'Horários sujeitos à disponibilidade no momento da confirmação.'};
}

export async function story(message,theme) {
  const {heading,days,intro,ending,warning}=parseStoryMessage(message);
  const canvas=document.createElement('canvas');
  canvas.width=1080;canvas.height=1920;
  const ctx=canvas.getContext('2d');
  if(!ctx) throw new Error('Não foi possível iniciar a criação da arte.');
  const palette={
    christmas:{dark:'#100909',mid:'#3D101D',silk:'#861D37',shine:'#DB7C91',gold:'#F0CF92',soft:'#FFF2D9',card:'#25161A',pill:'#6C2638',green:'#102C22'},
    newyear:{dark:'#110B1B',mid:'#30203E',silk:'#745180',shine:'#D9C1EF',gold:'#F2D28F',soft:'#FFF8E9',card:'#251B32',pill:'#483453',green:'#251B32'},
    standard:{dark:'#170C14',mid:'#492136',silk:'#9D4F73',shine:'#F4B4D0',gold:'#F3C8D8',soft:'#FFF0F5',card:'#301B29',pill:'#66344D',green:'#301B29'}
  };
  const p=palette[theme]||palette.standard;
  if(document.fonts?.load) {try{await document.fonts.load('110px "Great Vibes"');await document.fonts.load('600 32px Inter');}catch{}}
  ctx.textAlign='center';ctx.textBaseline='middle';
  function gradient(x1,y1,x2,y2,stops){const g=ctx.createLinearGradient(x1,y1,x2,y2);for(const [n,c] of stops)g.addColorStop(n,c);return g;}
  function round(x,y,w,h,r,fill,stroke,width=1){ctx.beginPath();ctx.roundRect(x,y,w,h,Math.min(r,w/2,h/2));if(fill){ctx.fillStyle=fill;ctx.fill();}if(stroke){ctx.strokeStyle=stroke;ctx.lineWidth=width;ctx.stroke();}}
  function text(value,x,y,font,color,max=900){ctx.font=font;ctx.fillStyle=color;ctx.fillText(value,x,y,max);}
  function lines(value,font,max){ctx.font=font;const result=[];let current='';for(const word of value.split(/\s+/).filter(Boolean)){const next=current?current+' '+word:word;if(current&&ctx.measureText(next).width>max){result.push(current);current=word;}else current=next;}if(current)result.push(current);return result;}
  function sparkle(x,y,r,alpha=1){ctx.save();ctx.globalAlpha=alpha;ctx.fillStyle=p.gold;ctx.beginPath();ctx.moveTo(x,y-r);ctx.quadraticCurveTo(x+r*.13,y-r*.13,x+r,y);ctx.quadraticCurveTo(x+r*.13,y+r*.13,x,y+r);ctx.quadraticCurveTo(x-r*.13,y+r*.13,x-r,y);ctx.quadraticCurveTo(x-r*.13,y-r*.13,x,y-r);ctx.fill();ctx.restore();}
  function crown(x,y){ctx.save();ctx.translate(x,y);ctx.strokeStyle=p.gold;ctx.lineWidth=3;ctx.lineJoin='round';ctx.beginPath();ctx.moveTo(-57,-12);ctx.lineTo(-37,33);ctx.quadraticCurveTo(0,20,37,33);ctx.lineTo(57,-12);ctx.lineTo(22,8);ctx.lineTo(0,-37);ctx.lineTo(-22,8);ctx.closePath();ctx.stroke();for(const [a,b] of [[-57,-12],[0,-37],[57,-12]]){ctx.beginPath();ctx.arc(a,b,5,0,Math.PI*2);ctx.fillStyle=p.gold;ctx.fill();}ctx.restore();}
  function ribbon(x,y,angle){ctx.save();ctx.translate(x,y);ctx.rotate(angle);const g=gradient(0,-140,0,170,[[0,p.dark],[.18,p.silk],[.36,p.shine],[.48,p.silk],[.67,p.mid],[.83,p.shine],[1,p.silk]]);ctx.beginPath();ctx.moveTo(-390,-90);ctx.bezierCurveTo(-150,-230,30,40,390,-90);ctx.lineTo(390,150);ctx.bezierCurveTo(90,245,-120,-25,-390,150);ctx.closePath();ctx.fillStyle=g;ctx.fill();ctx.strokeStyle=p.gold+'55';ctx.lineWidth=2;ctx.stroke();ctx.restore();}
  function branch(x,y,angle){ctx.save();ctx.translate(x,y);ctx.rotate(angle);ctx.strokeStyle='#5D8772';ctx.lineWidth=4;ctx.beginPath();ctx.moveTo(0,0);ctx.quadraticCurveTo(25,120,0,245);ctx.stroke();for(let i=0;i<11;i++){const yy=17+i*20;const span=55-i*2.5;for(const sign of [-1,1]){ctx.strokeStyle=i%2?'#315845':'#648D73';ctx.lineWidth=3;ctx.beginPath();ctx.moveTo(9,yy);ctx.lineTo(sign*span,yy-35);ctx.stroke();}}ctx.restore();}
  ctx.fillStyle=gradient(0,0,1080,1920,[[0,p.dark],[.38,p.mid],[.7,p.dark],[1,p.green]]);ctx.fillRect(0,0,1080,1920);
  for(const [x,y,r,color] of [[210,310,540,p.silk],[930,1580,560,p.silk],[530,850,620,p.mid]]){
    const glow=ctx.createRadialGradient(x,y,0,x,y,r);glow.addColorStop(0,color+'88');glow.addColorStop(1,color+'00');ctx.fillStyle=glow;ctx.fillRect(0,0,1080,1920);
  }
  ribbon(1000,45,-.55);ribbon(40,1870,-.32);
  if(theme==='christmas'){branch(78,50,-.62);branch(1010,1830,2.45);}
  for(let i=0;i<64;i++){const x=(i*137+29)%1080,y=(i*293+61)%1920;if(x<95||x>985||y<180||y>1740){ctx.fillStyle=p.gold+'45';ctx.beginPath();ctx.arc(x,y,1+i%4,0,Math.PI*2);ctx.fill();if(i%7===0)sparkle(x,y,9+i%8,.65);}}
  round(45,55,990,1810,38,null,p.gold+'99',2);
  round(57,67,966,1786,30,null,p.gold+'35',1);
  crown(540,178);
  sparkle(370,182,14,.85);sparkle(710,182,14,.85);
  text('Agenda Gaby',540,286,'116px "Great Vibes", Georgia, serif',p.soft,850);
  text(heading,540,375,'600 30px Inter, sans-serif',p.gold,840);
  text('Horários',540,460,'104px "Great Vibes", Georgia, serif',p.shine,820);
  text('D I S P O N Í V E I S',540,532,'700 43px Inter, sans-serif',p.soft,880);
  ctx.strokeStyle=p.gold+'90';ctx.lineWidth=2;ctx.beginPath();ctx.moveTo(190,575);ctx.lineTo(890,575);ctx.stroke();sparkle(540,575,10);
  const introLines=lines(intro,'400 30px Inter, sans-serif',850);
  const outroLines=lines(ending||'Agende seu horário!', '600 34px Inter, sans-serif',820);
  if(introLines.length>3||outroLines.length>3) throw new Error('Reduza a mensagem personalizada para manter a arte legível.');
  introLines.forEach((l,i)=>text(l,540,620+i*39,'400 30px Inter, sans-serif',p.soft));
  const top=620+Math.max(1,introLines.length)*39+25;
  const bottom=1515;
  const cols=days.length>3?2:1;
  const gap=20, width=cols===1?880:430;
  const chipCols=cols===1?Math.min(4,Math.max(2,Math.max(...days.map(d=>d.times.length)))):3;
  let chosen=null;
  for(const size of [1,.9,.8,.7,.65]){
    const head=Math.round((days.length===1?118:80)*size),chipH=Math.round((days.length===1?98:65)*size),pad=Math.round(23*size),innerGap=Math.round(12*size);
    const heights=days.map(d=>head+pad*2+Math.ceil(d.times.length/chipCols)*chipH+(Math.ceil(d.times.length/chipCols)-1)*innerGap);
    const rows=[];for(let i=0;i<heights.length;i+=cols)rows.push(Math.max(...heights.slice(i,i+cols)));
    const total=rows.reduce((a,b)=>a+b,0)+(rows.length-1)*gap;
    if(total<=bottom-top){chosen={head,chipH,pad,innerGap,rows,total,size};break;}
  }
  if(!chosen) throw new Error('Selecione menos datas ou horários por imagem para manter os Stories legíveis.');
  const {head,chipH,pad,innerGap,rows,total,size}=chosen;
  let y=top+(bottom-top-total)/2;
  for(let i=0;i<days.length;i+=cols){
    const row=days.slice(i,i+cols),rh=rows[Math.floor(i/cols)],rowW=row.length*width+(row.length-1)*gap;
    row.forEach((day,j)=>{
      const x=(1080-rowW)/2+j*(width+gap);
      ctx.save();ctx.shadowColor='#00000066';ctx.shadowBlur=22;ctx.shadowOffsetY=9;round(x,y,width,rh,30,gradient(x,y,x+width,y+rh,[[0,p.card],[1,p.dark]]));ctx.restore();
      round(x,y,width,rh,30,null,p.gold+'B3',2);
      round(x+9,y+9,width-18,head-12,22,gradient(x,y,x+width,y+head,[[0,p.silk],[1,p.mid]]));
      text(day.date,x+width/2,y+head/2+4,'700 '+Math.round((days.length===1?69:44)*size)+'px Inter, sans-serif',p.soft,width-50);
      const chipW=(width-pad*2-(chipCols-1)*innerGap)/chipCols;
      day.times.forEach((time,k)=>{
        const r=Math.floor(k/chipCols),c=k%chipCols,remaining=Math.min(chipCols,day.times.length-r*chipCols);
        const rowWidth=remaining*chipW+(remaining-1)*innerGap;
        const cx=x+(width-rowWidth)/2+c*(chipW+innerGap),cy=y+head+pad+r*(chipH+innerGap);
        round(cx,cy,chipW,chipH,18,p.pill,p.gold+'66',1.5);
        text(time,cx+chipW/2,cy+chipH/2,'600 '+Math.round((days.length===1?48:33)*size)+'px Inter, sans-serif',p.soft,chipW-12);
      });
    });
    y+=rh+gap;
  }
  const ctaH=outroLines.length*43+30;
  round(112,1535,856,ctaH,26,gradient(112,1535,968,1535,[[0,p.gold],[.5,p.soft],[1,p.gold]]));
  outroLines.forEach((l,i)=>text(l,540,1550+21.5+i*43,'600 34px Inter, sans-serif',p.dark,810));
  const warningLines=lines(warning,'400 25px Inter, sans-serif',820);
  warningLines.forEach((l,i)=>text(l,540,1535+ctaH+38+i*32,'400 25px Inter, sans-serif',p.soft,820));
  const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));
  if(!blob) throw new Error('Falha ao gerar a imagem.');
  download(blob,'Agenda-Gaby-Stories.png');
}
