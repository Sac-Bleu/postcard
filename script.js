"use strict";
const $=id=>document.getElementById(id), q=s=>document.querySelectorAll(s);
const defaults={orientation:"vertical",heading:"郵便はがき",zipFrame:true,nenga:false,stampSize:"normal",nengaX:0,nengaY:0,stampGuide:true,omitSurname:true,kanjiNums:true,font:"mincho",nameSize:25,addressSize:14,spacing:0.5,senderVisible:false,senderSize:9,offsetX:0,offsetY:0,nameX:0,nameY:0,addressX:0,addressY:0,senderX:0,senderY:0};
const emptySender=()=>({zip:"",address:"",building:"",name:""});
let settings={...defaults},sender=emptySender(),rows=[],selected=new Set(),current=null,source="サンプル住所録",sample=true;
const storeKey="postcard-layout-v1",senderKey="postcard-sender-v1";
const truth=v=>/^(true|1|yes|on|有|はい|済|送付停止|★|○|〇|✔|✓|☑|レ)$/i.test(String(v??"").normalize("NFKC").trim());
const normalize=s=>String(s??"").normalize("NFKC").trim();
const hira=s=>normalize(s).toLowerCase().replace(/[ァ-ヶ]/g,c=>String.fromCharCode(c.charCodeAt(0)-0x60));
const lookup=(o,k)=>String(o[k]??"").trim();
const joined=(...values)=>values.filter(Boolean).join("");
const sendingYear=k=>normalize(k).replace(/\s/g,"").match(/^(\d{4})出$/)?.[1]||"";
const sendingYears=data=>[...new Set(data.flatMap(o=>Object.keys(o).map(sendingYear).filter(Boolean)))].sort((a,b)=>b.localeCompare(a));
const mourningYears=o=>[...new Set(Object.keys(o).filter(k=>sendingYear(k)&&normalize(o[k]).includes("喪中")).map(sendingYear))].sort((a,b)=>b.localeCompare(a));
const isMourning=(r,year)=>Boolean(year&&r.mourningYears.includes(year));
const eligible=(r,exclude,year)=>(!exclude||!r.excluded)&&!isMourning(r,year);
function pruneSelection(records,selection,exclude,year){records.filter(r=>!eligible(r,exclude,year)).forEach(r=>selection.delete(r.id))}

function parseDelimited(text,delimiter=","){
  const result=[];let row=[],cell="",quoted=false;
  text=text.replace(/^\uFEFF/,"");
  for(let i=0;i<text.length;i++){
    const c=text[i];
    if(quoted){if(c==='"'){if(text[i+1]==='"'){cell+='"';i++}else quoted=false}else cell+=c;continue}
    if(c==='"'&&cell===""){quoted=true;continue}
    if(c===delimiter){row.push(cell);cell="";continue}
    if(c==="\r"||c==="\n"){if(c==="\r"&&text[i+1]==="\n")i++;row.push(cell);result.push(row);row=[];cell="";continue}
    cell+=c;
  }
  if(quoted)throw Error("引用符が閉じていないCSVです。");
  if(cell!==""||row.length){row.push(cell);result.push(row)}
  return result.filter(r=>r.some(v=>v.trim()!==""));
}
function parseAddressCSV(text){
  const variants=[",","\t",";"].map(d=>{try{return parseDelimited(text,d)}catch{return []}});
  const known=new Set(["姓","名","自宅住所1","自宅都道府県","会社名","自宅郵便番号","会社住所1"]);
  function score(r){return Math.max(0,...r.slice(0,8).map(line=>line.filter(v=>known.has(v.replace(/^\uFEFF/,"").trim())).length))}
  const best=variants.sort((a,b)=>score(b)-score(a))[0];
  if(score(best)<2)throw Error("住所録の列見出しが認識できません。「姓」「名」「自宅住所1」などの見出し付きCSVを書き出してください。");
  const hi=best.slice(0,8).findIndex(line=>line.filter(v=>known.has(v.trim())).length>=2);
  const headers=best[hi].map(h=>h.trim());
  return best.slice(hi+1).map(line=>Object.fromEntries(headers.map((h,i)=>[h,line[i]??""]))).filter(o=>["姓","名","会社名","自宅住所1","自宅住所","自宅番地等","会社住所1","会社番地等"].some(k=>lookup(o,k)));
}
function decodeCSV(bytes){
  const arr=new Uint8Array(bytes);
  if(arr[0]===255&&arr[1]===254)return new TextDecoder("utf-16le").decode(arr);
  if(arr[0]===254&&arr[1]===255)return new TextDecoder("utf-16be").decode(arr);
  try{return new TextDecoder("utf-8",{fatal:true}).decode(arr)}catch{return new TextDecoder("shift_jis",{fatal:true}).decode(arr)}
}
function mapRow(o,id){
  const get=k=>lookup(o,k);
  const entry={id,last:get("姓"),first:get("名"),kana:get("ふりがな")||joined(get("姓ふりがな"),get("名ふりがな")),honor:get("敬称"),group:get("グループ名"),excluded:truth(get("もう出さない")),company:get("会社名"),mourningYears:mourningYears(o)};
  for(const [key,prefix,max] of [["home","自宅",3],["companyData","会社",5]]){
    const companions=[];
    for(let i=1;i<=max;i++){
      const last=get(prefix+"連名"+i+"姓"),first=get(prefix+"連名"+i+"名"),honor=get(prefix+"連名"+i+"敬称");
      if(last||first)companions.push({last:last||(key==="home"?entry.last:""),first,honor});
    }
    entry[key]={zip:get(prefix+"郵便番号"),address:get(prefix+"住所1")||get(prefix+"住所")||joined(get(prefix+"都道府県"),get(prefix+"市区町村"),get(prefix+"番地等")),building:get(prefix+"建物名"),companions};
  }
  entry.extraHome=[4,5].some(i=>get("自宅連名"+i+"姓")||get("自宅連名"+i+"名"));
  entry.dest=entry.home.address||entry.home.building||!entry.companyData.address?"home":"company";
  return entry;
}
const exampleRows=[
 {"姓":"青木","名":"さくら","姓ふりがな":"あおき","名ふりがな":"さくら","敬称":"様","グループ名":"友人","自宅郵便番号":"123-4567","自宅住所1":"茨城県みどり市中央1-2-3","自宅建物名":"青葉マンション 101","自宅連名1名":"陽太","自宅連名1敬称":"様","自宅連名2名":"花","自宅連名2敬称":"ちゃん"},
 {"姓":"石井","名":"健太","姓ふりがな":"いしい","名ふりがな":"けんた","敬称":"様","グループ名":"親戚","自宅郵便番号":"234-5678","自宅住所1":"東京都さくら区東町2-15-8"},
 {"2027出":"喪中","姓":"小林","名":"美月","姓ふりがな":"こばやし","名ふりがな":"みづき","敬称":"様","グループ名":"友人","自宅郵便番号":"345-6789","自宅住所1":"神奈川県ひかり市南町4-5-6"},
 {"姓":"佐藤","名":"直樹","姓ふりがな":"さとう","名ふりがな":"なおき","敬称":"様","グループ名":"仕事","会社名":"株式会社みどり","会社郵便番号":"456-7890","会社住所1":"東京都青葉区丸の内1-3-5","会社建物名":"中央ビル 3F","会社連名1姓":"田中","会社連名1名":"凛","会社連名1敬称":"様"},
 {"姓":"山田","名":"太郎","姓ふりがな":"やまだ","名ふりがな":"たろう","敬称":"様","グループ名":"友人","自宅郵便番号":"567-8901","自宅住所1":"千葉県ひなた市桜町3-2-1"},
 {"姓":"渡辺","名":"恵","姓ふりがな":"わたなべ","名ふりがな":"めぐみ","敬称":"様","グループ名":"知人","自宅郵便番号":"678-9012","自宅住所1":"埼玉県そら市西町1-1-1","もう出さない":"TRUE"}
];
const example=()=>mapRow(exampleRows[0],-1);
function el(tag,cls,txt){const e=document.createElement(tag);if(cls)e.className=cls;if(txt!==undefined)e.textContent=txt;return e}
const name=r=>[r.last,r.first].filter(Boolean).join(" ")||r.company||"（氏名なし）";
const details=r=>r.dest==="company"?r.companyData:r.home;
function eligibleForPrint(r){return eligible(r,$("exclude").checked,$("mourningFilter").value)}
function visible(){
 const search=hira($("search").value),group=$("groupFilter").value;
 return rows.filter(r=>eligibleForPrint(r)&&(!group||r.group===group)&&(!search||hira([name(r),r.last+r.first,r.kana,r.group,r.home.zip,r.home.address,r.home.building,r.company,r.companyData.zip,r.companyData.address,r.companyData.building].join(" ")).includes(search))).sort((a,b)=>$("sortOrder").value==="kana"?hira(a.kana||name(a)).localeCompare(hira(b.kana||name(b)),"ja")||a.id-b.id:a.id-b.id);
}
function load(data,label,isSample){
 rows=data.map(mapRow);selected.clear();source=label;sample=isSample;current=null;$("search").value="";$("groupFilter").replaceChildren(new Option("すべてのグループ",""));
 [...new Set(rows.map(r=>r.group).filter(Boolean))].sort((a,b)=>a.localeCompare(b,"ja")).forEach(g=>$("groupFilter").append(new Option(g,g)));

 const years=sendingYears(data),filter=$("mourningFilter");
 filter.replaceChildren(new Option("喪中を除外しない（通常のカード）",""));
 years.forEach(year=>filter.append(new Option(year+"年の喪中を除外",year)));
 filter.value=years[0]||"";
 $("mourningFilterWrap").hidden=!years.length;
 $("sourceName").textContent=label;$("total").textContent=rows.length+"件";render();

}
function notice(txt,err=false){$("message").textContent=txt;$("message").className="notice"+(err?" error":"");$("message").hidden=!txt}
function render(){
 const v=visible();if(!v.some(r=>r.id===current))current=v[0]?.id??null;
 const list=$("contacts");list.replaceChildren();
 if(!v.length)list.append(el("p","empty",rows.length?"該当する宛先がありません。":"CSVを読み込むか、サンプルを開いてください。"));
 for(const r of v){const item=el("div","contact"+(r.id===current?" current":""));item.tabIndex=0;item.setAttribute("role","button");item.setAttribute("aria-label",name(r)+"をプレビュー");item.setAttribute("aria-current",r.id===current?"true":"false");
 const check=el("input");check.type="checkbox";check.checked=selected.has(r.id);check.setAttribute("aria-label",name(r)+"を印刷対象にする");check.addEventListener("click",e=>e.stopPropagation());check.addEventListener("change",()=>{check.checked?selected.add(r.id):selected.delete(r.id);updateSelection()});
 const body=el("div","contact-body");body.append(el("span","contact-name",name(r)));
 const d=details(r);body.append(el("span","contact-meta",[d.zip,d.address].filter(Boolean).join(" ")||"住所未入力"));body.append(el("span","contact-tag",[r.group,r.dest==="company"?"会社宛て":"",r.excluded?"送付停止":"",!$("mourningFilter").value&&r.mourningYears.length?r.mourningYears[0]+"年喪中":""].filter(Boolean).join(" · ")));item.append(check,body);
 function choose(){current=r.id;render()} item.addEventListener("click",choose);item.addEventListener("keydown",e=>{if(e.target===item&&(e.key==="Enter"||e.key===" ")){e.preventDefault();choose()}});
 list.append(item)}
 $("listCount").textContent=v.length+"件表示";$("position").textContent=(v.findIndex(r=>r.id===current)+1)+" / "+v.length;$("prev").disabled=!v.length||current===v[0].id;$("next").disabled=!v.length||current===v.at(-1).id;updateSelection();renderPreview();
}
function updateSelection(){const year=$("mourningFilter").value;const count=rows.filter(r=>isMourning(r,year)&&(!$("exclude").checked||!r.excluded)).length;$("mourningCount").textContent=year?count+"件の喪中を除外中":"";const v=visible(),n=v.filter(r=>selected.has(r.id)).length;$("selectAll").checked=v.length>0&&n===v.length;$("selectAll").indeterminate=n>0&&n<v.length;$("selectAll").disabled=!v.length;
 $("selectedCount").textContent=selected.size+"件選択";$("printHint").textContent=sample?"サンプルデータで確認中":selected.size?"選択済みの宛先を一括印刷":"印刷する宛先をチェック";$("batchPrint").disabled=!selected.size;$("batchPrint").textContent=selected.size?selected.size+"件を一括印刷":"選択した宛先を印刷";$("onePrint").disabled=current===null}
function digits(s){return normalize(s).replace(/[^0-9]/g,"")}
function kanji(s){return normalize(s).replace(/[0-9]/g,n=>"〇一二三四五六七八九"[+n]).replace(/(?<=[〇一二三四五六七八九])[-‐‑‒–—−](?=[〇一二三四五六七八九])/g,"ー")}
function block(cls,x,y,spacing){const e=el("div",cls);e.style.setProperty("--x",x+"mm");e.style.setProperty("--y",y+"mm");e.style.setProperty("--spacing",spacing+"pt");return e}
function personTexts(r,vertical){
 const d=details(r),base={last:r.last,first:r.first,honor:r.honor};
 const people=[base,...d.companions].filter(p=>p.last||p.first);
 return people.map((p,i)=>{
   const same=i>0&&p.last===r.last&&r.last&&settings.omitSurname;
   const last=same?(vertical?"　".repeat([...r.last].length):""):p.last;
   const gap=vertical?"　":" ";
   const full=[last,p.first].filter(Boolean).join(gap);
   const honor=p.honor?gap+p.honor:"";
   return full+honor;
 });
}
const sampleSender={zip:"111-2222",address:"茨城県みどり市南町1-1",building:"青葉ハイツ 202",name:"青山 一郎"};
function senderLines(data,vertical){
 const conv=s=>vertical&&settings.kanjiNums?kanji(s):s;
 const zip=data.zip.trim(),z=digits(zip);
 return [[zip?("〒"+(z.length===7?z.slice(0,3)+"-"+z.slice(3):zip)):"","sender-zip"],[conv(data.address.trim()),"sender-address"],[conv(data.building.trim()),"sender-building"],[data.name.trim(),"sender-person"]].flatMap(([value,cls])=>value.split(/\r?\n/).filter(Boolean).map(text=>({text,cls})));
}
function senderFontSize(lines,vertical){
 if(vertical){
  const body=lines.filter(v=>v.cls!=="sender-zip");
  // Relative address/name sizes match the CSS. Reserve 4mm for the name's inset.
  const factor=v=>v.cls==="sender-person"?1.12:.88;
  const width=body.reduce((sum,v)=>sum+factor(v)*1.25,0);
  const across=(18-Math.max(0,body.length-1)*.7)*2.8346/Math.max(1,width);
  const inline=Math.min(Infinity,...body.map(v=>(v.cls==="sender-person"?62:66)*2.8346/(Math.max(1,[...v.text].length)*factor(v))));
  return Math.min(settings.senderSize,across,inline);
 }
 const longest=Math.max(1,...lines.map(v=>[...v.text].length));
 return Math.min(settings.senderSize,84*2.8346/longest,20*2.8346/(Math.max(1,lines.length)*1.25));
}
function senderIssues(){
 if(!settings.senderVisible)return [];
 const lines=senderLines(sender,settings.orientation==="vertical"),issues=[];
 if(!sender.name.trim()||!sender.address.trim())issues.push("差出人の氏名・住所を確認");
 if(sender.zip.trim()&&digits(sender.zip).length!==7)issues.push("差出人の郵便番号を確認");
 if(lines.length&&senderFontSize(lines,settings.orientation==="vertical")<7)issues.push("差出人の文字が小さくなります。プレビューを確認");
 return issues;
}
function fitCard(r,{test=false,preview=false}={}){

 const vertical=settings.orientation==="vertical",largeStamp=settings.stampSize==="lottery",card=el("div","postcard "+settings.orientation+" "+settings.font+(largeStamp?" stamp-large":""));

 const layout=el("div","layout");layout.style.setProperty("--ox",settings.offsetX+"mm");layout.style.setProperty("--oy",settings.offsetY+"mm");card.append(layout);
 if(settings.heading)layout.append(el("div","card-heading",settings.heading));
 if(settings.stampGuide&&preview)layout.append(el("div","stamp-guide",largeStamp?"切手位置 26×52mm":"切手位置"));
 if(settings.nenga){const mark=el("div","nenga","年賀");mark.style.setProperty("--nenga-x",settings.nengaX+"mm");mark.style.setProperty("--nenga-y",settings.nengaY+"mm");layout.append(mark)}
 if(!r){layout.append(el("div","empty-card","宛先を選択してください"));return card}
 const d=details(r),z=digits(d.zip);
 if(z.length===7||!d.zip){const zip=el("div","post-zip"+(settings.zipFrame?" frames":""));for(let i=0;i<7;i++)zip.append(el("span","",z[i]||""));layout.append(zip)}
 else layout.append(el("div","post-zip invalid",d.zip));
 const conv=s=>vertical&&settings.kanjiNums?kanji(s):s;
 const addr=[d.address,d.building].filter(Boolean).map(conv);
 const addrBlock=block("address-block",settings.addressX,settings.addressY,settings.spacing);
 // Estimate inline length conservatively; the UI allows manual correction.
 let longest=Math.max(1,...addr.map(v=>[...v].length));
 let addressPt=Math.min(settings.addressSize,vertical?(103*2.8346/longest-settings.spacing):((largeStamp?52:76)*2.8346/longest-settings.spacing));addressPt=Math.max(7,addressPt);addrBlock.style.fontSize=addressPt+"pt";
 addr.forEach(a=>addrBlock.append(el("div","address-line",a)));layout.append(addrBlock);
 const people=personTexts(r,vertical);
 let org=r.dest==="company"?r.company:"";
 if(org&&!people.length)org+=" 御中";
 const senderDataLines=settings.senderVisible?senderLines(test?sampleSender:sender,vertical):[];
 const single=people.length===1&&!org;
 const reserveSender=vertical&&senderDataLines.length>0&&!single;
 const names=block("names-block"+(single?" single-person":"")+(reserveSender?" sender-space":""),settings.nameX,settings.nameY,settings.spacing);
 const cols=people.length+(org?1:0),length=Math.max(1,...people.map(v=>[...v].length),org?[...org].length*.76:0);
 // Center the complete group on x=50mm. Leave room for a tall stamp at x=6–32mm.
 const width=single&&!largeStamp?43:largeStamp?32:36;
 if(vertical)names.style.setProperty("--names-width",width+"mm");
 const inline=vertical?91:79,across=vertical?width:settings.senderVisible?46:55;
 let namePt=Math.min(settings.nameSize,inline*2.8346/length-settings.spacing,(across-Math.max(0,cols-1)*(vertical?2:.7))*2.8346/(Math.max(1,cols)*1.42));namePt=Math.max(7,namePt);
 names.style.fontSize=namePt+"pt";
 if(org)names.append(el("div","company-info",org));
 people.forEach(p=>names.append(el("div","person",p)));layout.append(names);
 if(settings.senderVisible){
 const lines=senderDataLines;
 if(lines.length){const sb=block("sender-block",settings.senderX,settings.senderY,0);
 sb.style.fontSize=Math.max(5,senderFontSize(lines,vertical))+"pt";
 if(vertical){
  const columns=el("div","sender-columns");
  for(const {text,cls} of lines){
   const node=el("div",cls,text);
   if(cls!=="sender-zip")columns.append(node);
  }
  if(columns.children.length)sb.append(columns);
  for(const {text,cls} of lines)if(cls==="sender-zip")sb.append(el("div",cls,text));
 }else lines.forEach(({text,cls})=>sb.append(el("div",cls,text)));
 layout.append(sb)}
 }
 if(test)layout.append(el("div","calibration"));
 return card;
}
function scalePreview(){const stage=$("stage"),wrap=$("paperWrap");const w=100*96/25.4,h=148*96/25.4;const warn=$("previewWarning").hidden?0:40;const scale=Math.max(.35,Math.min((stage.clientWidth-34)/w,(stage.clientHeight-32-warn)/h,1.22));wrap.style.width=w*scale+"px";wrap.style.height=h*scale+"px";$("paperPreview").style.transform="scale("+scale+")"}
function warnings(r){if(!r)return [];const d=details(r),issues=[];if(!d.address&&!d.building)issues.push("住所が未入力");if(r.dest==="home"&&r.extraHome)issues.push("自宅連名4・5は手書き対応");if(digits(d.zip).length!==7)issues.push("郵便番号を確認");if(!r.last&&!r.first&&!(r.dest==="company"&&r.company))issues.push("氏名が未入力");return issues}
function renderPreview(){
 const r=rows.find(r=>r.id===current);$("previewLabel").textContent=r?name(r)+(sample?"（サンプル）":""):"宛先未選択";
 $("paperPreview").replaceChildren(fitCard(r,{preview:true}));
 const issues=[...warnings(r),...senderIssues()];$("previewWarning").textContent=issues.join(" ・ ");$("previewWarning").hidden=!issues.length;
 q("[data-dest]").forEach(b=>{b.disabled=!r;b.classList.toggle("active",!!r&&b.dataset.dest===r.dest);b.setAttribute("aria-pressed",!!r&&b.dataset.dest===r.dest)});
 scalePreview();
}
function syncSettings(){q("[data-setting]").forEach(i=>{const k=i.dataset.setting;if(i.type==="checkbox")i.checked=!!settings[k];else i.value=settings[k];const o=document.querySelector('[data-output="'+k+'"]');if(o)o.textContent=settings[k]+" pt"});
 q("[data-orient]").forEach(b=>{b.classList.toggle("active",b.dataset.orient===settings.orientation);b.setAttribute("aria-pressed",b.dataset.orient===settings.orientation)});
 $("senderFields").hidden=!settings.senderVisible;
}
function printCards(list,test=false){if(!test)list=list.filter(eligibleForPrint);if(!list.length)return;
 if(!test){const bad=list.filter(r=>warnings(r).length);if(bad.length&&!confirm(bad.length+"件に住所・郵便番号などの確認事項があります。プレビューを確認しましたか？ 印刷を続けますか？"))return;
 if(senderIssues().length&&!confirm(senderIssues().join(" ・ ")+"。印刷を続けますか？"))return;
 if(sample&&!confirm("サンプルの架空住所を印刷します。よろしいですか？"))return;}
 const pages=$("printPages");pages.replaceChildren(...list.map(r=>fitCard(r,{test})));try{window.print()}catch(error){pages.replaceChildren();notice("印刷画面を開けませんでした。ブラウザでの印刷設定を確認して、もう一度お試しください。",true);console.error(error)}}
window.addEventListener("afterprint",()=>{$("printPages").replaceChildren()});
try{const saved=JSON.parse(localStorage.getItem(storeKey)||"null");if(saved&&typeof saved==="object"){for(const k in defaults)if(k!=="senderVisible"&&typeof saved[k]===typeof defaults[k])settings[k]=saved[k]}}catch{}
settings.senderSize=Math.min(12,Math.max(7,settings.senderSize));
if(!["normal","lottery"].includes(settings.stampSize))settings.stampSize="normal";
function syncSender(){q("[data-sender]").forEach(i=>i.value=sender[i.dataset.sender])}
function senderStatus(s){$("senderStatus").textContent=s}
try{
 const saved=JSON.parse(localStorage.getItem(senderKey)||"null");
 if(saved&&typeof saved==="object"){
  for(const k in sender)if(typeof saved[k]==="string")sender[k]=saved[k];
  senderStatus("このブラウザに保存済みの差出人情報があります。編集後は再保存してください。");
 }
}catch{}
$("openFile").onclick=()=>$("fileInput").click();
$("fileInput").onchange=async e=>{const file=e.target.files[0];if(!file)return;try{const data=parseAddressCSV(decodeCSV(await file.arrayBuffer()));if(!data.length)throw Error("住所録のデータ行がありません。");load(data,file.name,false);notice(data.length+"件を読み込みました。住所録はブラウザ内だけで処理されます。")}catch(err){notice("読み込めませんでした："+err.message,true)}finally{e.target.value=""}};
$("sampleBtn").onclick=()=>{if(!sample&&rows.length&&!confirm("現在の住所録をクリアしてサンプルを表示しますか？"))return;load(exampleRows,"サンプル住所録",true);notice("架空の住所録を表示しています。")};
$("clearData").onclick=()=>{if(rows.length&&!confirm("読み込んだ住所録と印刷対象をクリアしますか？"))return;load([],"未読み込み",false);notice("住所録をクリアしました。")};
$("search").oninput=render;$("groupFilter").onchange=render;$("sortOrder").onchange=render;const exclusionChanged=()=>{pruneSelection(rows,selected,$("exclude").checked,$("mourningFilter").value);render()};$("exclude").onchange=exclusionChanged;$("mourningFilter").onchange=exclusionChanged;
$("selectAll").onchange=e=>{visible().forEach(r=>e.target.checked?selected.add(r.id):selected.delete(r.id));render()};
$("clearSelected").onclick=()=>{selected.clear();render()};
$("prev").onclick=()=>{const v=visible(),i=v.findIndex(r=>r.id===current);if(i>0){current=v[i-1].id;render()}};
$("next").onclick=()=>{const v=visible(),i=v.findIndex(r=>r.id===current);if(i<v.length-1){current=v[i+1].id;render()}};
q("[data-dest]").forEach(b=>b.onclick=()=>{const r=rows.find(r=>r.id===current);if(r){r.dest=b.dataset.dest;render()}});
q("[data-orient]").forEach(b=>b.onclick=()=>{settings.orientation=b.dataset.orient;syncSettings();renderPreview()});
q("[data-setting]").forEach(i=>{i.addEventListener("input",()=>{const k=i.dataset.setting;let v=i.type==="checkbox"?i.checked:i.type==="range"||i.type==="number"?Number(i.value):i.value;if(i.type==="number"||i.type==="range")v=Math.max(Number(i.min),Math.min(Number(i.max),v));settings[k]=v;const o=document.querySelector('[data-output="'+k+'"]');if(o)o.textContent=v+" pt";$("senderFields").hidden=!settings.senderVisible;renderPreview()})});
q("[data-sender]").forEach(i=>i.oninput=()=>{sender[i.dataset.sender]=i.value;senderStatus("変更は未保存です。必要な場合だけ保存してください。");renderPreview()});
$("saveSender").onclick=()=>{
 try{localStorage.setItem(senderKey,JSON.stringify(sender));senderStatus("このブラウザに差出人情報を保存しました。")}
 catch{senderStatus("保存できませんでした。入力内容はこのページを開いている間だけ保持されます。")}
};
$("deleteSender").onclick=()=>{
 if(!confirm("保存済みの差出人情報と現在の入力内容を削除しますか？"))return;
 sender=emptySender();syncSender();renderPreview();
 try{localStorage.removeItem(senderKey);senderStatus("差出人情報を削除しました。")}
 catch{senderStatus("保存済み情報を削除できませんでした。ブラウザのサイトデータを削除してください。")}
};
$("resetSettings").onclick=()=>{if(confirm("レイアウトを初期値に戻しますか？")){settings={...defaults};syncSettings();renderPreview();$("saveStatus").textContent="初期値に戻しました（保存するまで前回の設定は保持）。"}};
$("saveSettings").onclick=()=>{try{localStorage.setItem(storeKey,JSON.stringify({...settings,senderVisible:false}));$("saveStatus").textContent="レイアウト設定をこのブラウザに保存しました。"}catch{$("saveStatus").textContent="このブラウザでは保存できませんでした。"}};
$("helpBtn").onclick=()=>$("help").showModal();$("closeHelp").onclick=()=>$("help").close();
$("testPrint").onclick=()=>printCards([example()],true);$("onePrint").onclick=()=>printCards(rows.filter(r=>r.id===current));$("batchPrint").onclick=()=>printCards(rows.filter(r=>selected.has(r.id)).sort((a,b)=>$("sortOrder").value==="kana"?hira(a.kana||name(a)).localeCompare(hira(b.kana||name(b)),"ja")||a.id-b.id:a.id-b.id));
new ResizeObserver(scalePreview).observe($("stage"));syncSettings();syncSender();load(exampleRows,"サンプル住所録",true);
