'use strict';
/* “What I do” and “Packages” blocks for the email.
   Your services and package prices are remembered in this browser, so you set them once. */
const PROFILE_KEY='mrg-email-studio-profile-v1';
const SERVICE_COUNT=6,PLAN_COUNT=3;
const serviceDefaults={
  show_services:'yes',show_plans:'',
  services_title:'What I can help with',
  service_1_name:'Amazon listing setup & images',service_1_text:'Titles, bullet points and main, infographic and lifestyle images that sell on mobile.',
  service_2_name:'A+ / EBC content',service_2_text:'Brand story modules that answer buyer questions and lift trust.',
  service_3_name:'Brand identity',service_3_text:'Logo, colours, packaging and a simple brand kit your team can reuse.',
  service_4_name:'Book covers & KDP',service_4_text:'Covers and interiors formatted and ready for Amazon KDP.',
  service_5_name:'Social media graphics',service_5_text:'Posts, ads and launch visuals in your brand style.',
  service_6_name:'Product & YouTube video editing',service_6_text:'Short product videos, reels and long-form YouTube edits.',
  plans_title:'Simple packages',plans_note:'Every new client starts with one free sample concept, so you can judge the quality first.',
  plan_1_name:'Starter',plan_1_price:'',plan_1_items:'1 design or image set\n2 rounds of changes\nDelivered in 3 days',
  plan_2_name:'Growth',plan_2_price:'',plan_2_items:'Up to 7 images or designs\nUnlimited changes within scope\nSource files included',
  plan_3_name:'Full brand',plan_3_price:'',plan_3_items:'Complete listing or brand set\nPriority delivery\nOne month of support'
};
const PROFILE_KEYS=Object.keys(serviceDefaults).filter(key=>!['show_services','show_plans'].includes(key));
function loadProfile(){try{const saved=JSON.parse(localStorage.getItem(PROFILE_KEY)||'{}');const clean={};for(const key of PROFILE_KEYS)if(typeof saved[key]==='string')clean[key]=saved[key].slice(0,600);return clean;}catch{return {};}}
function saveProfile(){try{const data={};for(const key of PROFILE_KEYS)data[key]=String(state[key]||'');localStorage.setItem(PROFILE_KEY,JSON.stringify(data));}catch{}}
Object.assign(defaults,serviceDefaults,loadProfile());
for(const key of Object.keys(serviceDefaults))if(typeof state[key]!=='string')state[key]=defaults[key];

const e=value=>EmailStudio.escape(value);
function servicesHtml(){
  const items=[];for(let i=1;i<=SERVICE_COUNT;i++){const name=String(state[`service_${i}_name`]||'').trim();if(name)items.push({name,text:String(state[`service_${i}_text`]||'').trim()});}
  if(!items.length)return '';
  const cell=item=>item?`<td class="two-col" valign="top" style="padding:8px 8px 8px 0;"><table role="presentation" width="100%"><tr><td valign="top" width="26" style="padding-top:3px;"><div style="width:18px;height:18px;border-radius:9px;background:#e7f0ff;color:#2f6bff;font-size:12px;line-height:18px;text-align:center;font-weight:800;">✓</div></td><td valign="top"><div style="font-size:14px;line-height:20px;font-weight:800;color:#152034;">${e(item.name)}</div>${item.text?`<div style="margin-top:2px;font-size:13px;line-height:19px;color:#69758a;">${e(item.text)}</div>`:''}</td></tr></table></td>`:'<td class="two-col"></td>';
  let rows='';for(let i=0;i<items.length;i+=2)rows+=`<tr>${cell(items[i])}${cell(items[i+1])}</tr>`;
  return `<tr data-block="services"><td class="mobile-pad" style="padding:8px 44px 18px;"><div style="font-size:11px;letter-spacing:1.6px;font-weight:800;color:#2f6bff;text-transform:uppercase;">${e(state.services_title||'What I can help with')}</div><table role="presentation" width="100%" style="margin-top:10px;">${rows}</table></td></tr>`;
}
function plansHtml(){
  const plans=[];for(let i=1;i<=PLAN_COUNT;i++){const name=String(state[`plan_${i}_name`]||'').trim();if(name)plans.push({i,name,price:String(state[`plan_${i}_price`]||'').trim(),items:String(state[`plan_${i}_items`]||'').split('\n').map(line=>line.trim()).filter(Boolean).slice(0,6)});}
  if(!plans.length)return '';
  const width=Math.floor(100/plans.length);
  const card=plan=>{const featured=plan.i===2&&plans.length>1;return `<td class="plan-col" valign="top" width="${width}%" style="padding:6px;"><table role="presentation" width="100%" style="border:${featured?'2px solid #2f6bff':'1px solid #d6e0ee'};border-radius:12px;background:${featured?'#f3f7ff':'#ffffff'};"><tr><td style="padding:16px 16px 18px;">${featured?'<div style="display:inline-block;margin-bottom:8px;padding:3px 8px;border-radius:20px;background:#2f6bff;color:#ffffff;font-size:10px;font-weight:800;letter-spacing:.6px;">MOST CHOSEN</div>':''}<div style="font-size:15px;font-weight:800;color:#152034;">${e(plan.name)}</div><div style="margin-top:4px;font-size:${plan.price?'20px':'13px'};line-height:26px;font-weight:800;color:${plan.price?'#061a33':'#69758a'};">${e(plan.price||'Quote on request')}</div>${plan.items.map(item=>`<div style="margin-top:7px;font-size:13px;line-height:18px;color:#4f5b70;">✓&nbsp; ${e(item)}</div>`).join('')}</td></tr></table></td>`;};
  return `<tr data-block="plans"><td class="mobile-pad" style="padding:6px 38px 10px;"><div style="padding:0 6px;font-size:11px;letter-spacing:1.6px;font-weight:800;color:#2f6bff;text-transform:uppercase;">${e(state.plans_title||'Packages')}</div><table role="presentation" width="100%" style="margin-top:8px;"><tr>${plans.map(card).join('')}</tr></table>${state.plans_note?`<p style="margin:10px 6px 0;font-size:12px;line-height:18px;color:#69758a;">${e(state.plans_note)}</p>`:''}</td></tr>`;
}
/* Called by app.js template(): adds the blocks above the offer and call-to-action. */
function addServicesAndPlans(doc){
  const anchor=doc.querySelector('a.cta')?.closest('td.mobile-pad')?.closest('tr');if(!anchor)return;
  const html=(state.show_services==='yes'?servicesHtml():'')+(state.show_plans==='yes'?plansHtml():'');
  if(!html)return;
  const holder=doc.createElement('tbody');holder.innerHTML=html;
  for(const row of [...holder.querySelectorAll(':scope > tr')])anchor.before(row);
  const style=doc.querySelector('style');
  if(style&&!style.textContent.includes('.plan-col'))style.textContent+='\n@media only screen and (max-width: 620px){.plan-col{display:block !important;width:100% !important;}}';
}

/* Editor section: two switches, then the details you set once. */
function toggle(key,label){
  const wrap=document.createElement('label');wrap.className='switch-row';
  const box=document.createElement('input');box.type='checkbox';box.checked=state[key]==='yes';box.setAttribute('role','switch');
  box.onchange=()=>{state[key]=box.checked?'yes':'';dirty=true;render();};
  wrap.append(box,Object.assign(document.createElement('span'),{textContent:label}));return wrap;
}
function profileField(key,label,type='text'){
  const holder=field(key,label,type);
  holder.querySelector('input,textarea')?.addEventListener('input',saveProfile);
  return holder;
}
function servicesSection(){
  const section=document.createElement('section');section.className='form-section services-section';
  section.innerHTML='<div class="form-section-heading"><span>✓</span><div><strong>Services & packages</strong><small>Show what you offer and your prices. Set them once — this browser remembers them.</small></div></div>';
  const switches=document.createElement('div');switches.className='switch-group';
  switches.append(toggle('show_services','Show my services in this email'),toggle('show_plans','Show my packages and prices'));
  section.append(switches);
  const details=document.createElement('details');details.className='services-details';
  details.append(Object.assign(document.createElement('summary'),{textContent:'Edit services and packages'}));
  const body=document.createElement('div');body.className='services-body';
  body.append(profileField('services_title','Services heading'));
  for(let i=1;i<=SERVICE_COUNT;i++){const row=document.createElement('div');row.className='field-grid';row.append(profileField(`service_${i}_name`,`Service ${i}`),profileField(`service_${i}_text`,'One-line description'));body.append(row);}
  const hint=document.createElement('p');hint.className='hint';hint.textContent='Leave a service name empty to hide it. Leave a price empty to show “Quote on request”. Write one included item per line.';
  body.append(hint,profileField('plans_title','Packages heading'));
  for(let i=1;i<=PLAN_COUNT;i++){const box=document.createElement('div');box.className='plan-editor';const row=document.createElement('div');row.className='field-grid';row.append(profileField(`plan_${i}_name`,`Package ${i}${i===2?' (highlighted)':''}`),profileField(`plan_${i}_price`,'Price, e.g. From $49'));box.append(row,profileField(`plan_${i}_items`,'What is included','textarea'));body.append(box);}
  body.append(profileField('plans_note','Note under the packages','textarea'));
  details.append(body);section.append(details);
  return section;
}
draw();render();
