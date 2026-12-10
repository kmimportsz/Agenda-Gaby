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

export async function story(message,theme) {
  const lines=message.split('\n');
  const canvas=document.createElement('canvas');
  canvas.width=1080;canvas.height=1920;
  const ctx=canvas.getContext('2d');
  const colors={christmas:['#12392D','#FFFDF6','#D9B16B','#912337'],newyear:['#221A34','#FFF8E6','#DABD82','#423054'],standard:['#743A54','#FFF5F8','#D86B98','#A94D76']}[theme];
  const [ink,paper,accent,band]=colors;
  const gradient=ctx.createLinearGradient(0,0,1080,1920);
  gradient.addColorStop(0,paper);gradient.addColorStop(1,'#ffffff');
  ctx.fillStyle=gradient;ctx.fillRect(0,0,1080,1920);
  ctx.strokeStyle=accent;ctx.lineWidth=3;ctx.strokeRect(46,46,988,1828);
  ctx.fillStyle=band;ctx.fillRect(74,100,932,300);
  ctx.textAlign='center';ctx.fillStyle='#ffffff';ctx.font='italic 78px Georgia';ctx.fillText('Agenda Gaby',540,240);
  ctx.font='bold 34px sans-serif';ctx.fillText(lines[0],540,327,820);
  let size=lines.length>30?32:42;
  function wrap(text) {
    const result=[];
    for (const line of text) {
      let current='';
      for(const word of line.split(' ')) {
        if (ctx.measureText(current+' '+word).width>840&&current) {result.push(current);current=word;}
        else current=current?current+' '+word:word;
      }
      result.push(current);
    }
    return result;
  }
  ctx.font=size+'px sans-serif';
  let body=wrap(lines.slice(1));
  while(body.length*size*1.38>1330 && size>25) {
    size--;ctx.font=size+'px sans-serif';body=wrap(lines.slice(1));
  }
  if (body.length*size*1.38>1330) throw new Error('Selecione menos horários para que o texto fique legível nos Stories.');
  ctx.fillStyle=ink;
  body.forEach((line,i)=>ctx.fillText(line,540,460+i*size*1.38,840));
  const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));
  if(!blob) throw new Error('Falha ao gerar a imagem.');
  download(blob,'Agenda-Gaby-Stories.png');
}
