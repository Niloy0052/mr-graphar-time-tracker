/* All project data remains in memory until the user explicitly downloads it. */
'use strict';
if(window.self!==window.top)document.body.classList.add('office-embedded');
const $=id=>document.getElementById(id);
const defaults={recipient:'',subject:'A visual suggestion for your Amazon listing',brand_name:'Your brand',first_name:'',product_name:'Your product',category:'Your category',sender_name:'Niloy Saha',sender_email:'niloysaha216@gmail.com',studio_name:'MR Graphar Creative Studio',sender_role:'Amazon Listing & A+ Content Designer',website_url:'https://mrgraphar.com',portfolio_url:'',linkedin_url:'',free_sample_url:'',header_label:'AMAZON LISTING DESIGN',hero_title:'A clearer visual story for your product.',hero_highlight:'Built around the customer’s key question.',intro_text:'',opportunity_title:'A clearer way to present the product',opportunity_body:'The current listing could communicate its main benefit more quickly, especially for customers viewing it on mobile.',personalized_opportunity:'Add one specific and factual observation about this listing.',improvement_one:'Clearer visual hierarchy in secondary listing images.',improvement_two:'Benefit-led layouts that are easy to read on mobile.',improvement_three:'A consistent visual style across the image set.',offer_text:'If this direction is relevant, I would be happy to share a concise recommendation tailored to the product.',offer_note:'You can reply directly to this email if you would like me to send the details.',cta_label:'Reply to discuss →',footer_text:'MR Graphar · Product-specific creative direction',logo_png_url:'assets/logo.png',before_image_url:'assets/demo-before.png',after_image_url:'assets/demo-after.png',accent:'#2f6bff',highlight:'#b8ff44',navy:'#061a33',demo:true};
defaults.intro_text='Hi {{first_name}}, I’m {{sender_name}} from {{studio_name}}. I reviewed the {{product_name}} listing and wanted to share one concise visual suggestion.';
defaults.sample_mode=false;
defaults.personalized_opportunity='';
defaults.no_visuals=false;
defaults.booking_url=EmailStudio.defaultBookingUrl;
let state={...defaults},active='client',dirty=false,toastTimer;
const bundledImages=['assets/logo.png','assets/demo-before.png','assets/demo-after.png'];
const groups={
 client:{title:'Recipient',note:'Start with one person and one company. Use a team greeting if you do not know their name.',fields:[['recipient','Recipient email','email'],['subject','Email subject'],['brand_name','Company / brand'],['first_name','Contact first name (optional)'],['product_name','Product name'],['category','Product category']]},
 message:{title:'Message',note:'All copy is editable. Use {{first_name}}, {{brand_name}}, {{product_name}}, {{category}} or {{sender_name}} to personalize text live. Keep claims and observations factual.',fields:[['header_label','Header label'],['hero_title','Headline'],['hero_highlight','Highlighted headline'],['intro_text','Personalized introduction','textarea'],['opportunity_title','Opportunity heading'],['opportunity_body','Opportunity description','textarea'],['personalized_opportunity','Specific design opportunity','textarea'],['improvement_one','Improvement 1'],['improvement_two','Improvement 2'],['improvement_three','Improvement 3'],['offer_text','Free sample offer','textarea'],['offer_note','Reply instructions'],['cta_label','Sample button text'],['footer_text','Footer note']]},
 images:{title:'Images',note:'Upload PNG, JPEG or WebP (up to 5 MB each), or paste a public HTTPS image URL. Uploads are embedded in .eml. Gmail copy requires HTTPS image links.',images:[['logo_png_url','Header logo'],['before_image_url','Before — actual product image'],['after_image_url','After — your concept']]},
 brand:{title:'Sender',note:'Update your identity and working links. A blank LinkedIn or portfolio link hides that link from the exported email.',fields:[['sender_name','Sender name'],['sender_email','Sender email','email'],['studio_name','Studio / company'],['sender_role','Role / job title'],['website_url','Website URL','url'],['portfolio_url','Portfolio URL','url'],['linkedin_url','LinkedIn URL (optional)','url'],['free_sample_url','Free sample link (optional)','url'],['accent','Button / accent color','color'],['highlight','Highlight color','color'],['navy','Header color','color']]}
};
groups.brand.fields.splice(8,0,['booking_url','Call booking URL (blank to hide)','url']);
function toast(text){$('status').textContent=text;$('status').style.display='block';clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('status').style.display='none',9000);}
function template(){let html=window.EMAIL_TEMPLATE;
 if(state.footer_text?.startsWith('DEMO ONLY'))state.sample_mode=true;
 if(state.sample_mode)html=html.replaceAll('BEFORE · CURRENT','BEFORE · DEMO').replaceAll('AFTER · CONCEPT','AFTER · DEMO CONCEPT').replaceAll('Current Amazon listing image','Original generated demo image').replaceAll('Current listing image','Original generated demo image').replaceAll('Your tailored redesign concept','Illustrative concept — not client work').replaceAll('Specific opportunity:','Demo direction:');
 // Only images supplied by this editor can become local demo URLs.
 const values={...state};for(const key of ['logo_png_url','before_image_url','after_image_url']){if(bundledImages.includes(values[key]))values[key]=new URL(values[key],location.href).href;}
 let output=EmailStudio.render(html,values);
 // Relative demo images are trusted bundled assets, not arbitrary project URLs.
 for(const key of ['logo_png_url','before_image_url','after_image_url'])if(bundledImages.includes(state[key]))output=output.replace(`src="" data-image="${key}"`,`src="${EmailStudio.escape(new URL(state[key],location.href).href)}" data-image="${key}"`);
 const parsed=new DOMParser().parseFromString(output,'text/html');
 if(state.no_visuals){const img=parsed.querySelector('img[data-image="before_image_url"]');img?.closest('td.mobile-pad')?.closest('tr')?.remove();}
 if(typeof addServicesAndPlans==='function')addServicesAndPlans(parsed);
 if(!state.personalized_opportunity.trim())for(const paragraph of parsed.querySelectorAll('p')){if(paragraph.querySelector('strong')?.textContent.trim()==='Specific opportunity:')paragraph.remove();}
 for(const a of parsed.querySelectorAll('a'))if(!a.getAttribute('href'))a.closest('[data-optional]')?.remove();
 return '<!doctype html>\n'+parsed.documentElement.outerHTML;
}
function render(){const html=template();$('preview').srcdoc=html;$('subject-preview').textContent=state.subject||'(no subject)';$('demo-label').textContent=state.demo||state.sample_mode?'DEMO CONTENT':'CUSTOM CONTENT';$('save-state').textContent=dirty?'Unsaved changes':'Session only';updateWorkflow();}
function edited(key,value){state[key]=value;state.demo=state.no_visuals?false:['logo_png_url','before_image_url','after_image_url'].some(k=>bundledImages.includes(state[k]));dirty=true;render();}
function updateWorkflow(){const steps=document.querySelectorAll('.workflow-steps li');if(!steps.length)return;const readyToWrite=Boolean(window.SelectedMailConnection?.connected||(!window.SelectedMailConnection&&window.GmailConnection?.connected));const written=emailOk(state.recipient)&&Boolean(state.subject.trim()&&state.intro_text.trim());const visuals=state.no_visuals||(!state.demo&&['before_image_url','after_image_url'].every(key=>EmailStudio.url(state[key],true)));[readyToWrite,written,visuals,false].forEach((done,index)=>{steps[index].classList.toggle('done',done);steps[index].classList.toggle('active',!done&&(index===0||[readyToWrite,written,visuals].slice(0,index).every(Boolean)));});}
const placeholders={recipient:'client@company.com',subject:'A visual idea for your Amazon listing',brand_name:'Company or brand name',first_name:'Contact name',product_name:'Product name',category:'Product category',intro_text:'Write a short, personal opening for this client…',personalized_opportunity:'Add one specific observation from the real listing…'};
function field(key,label,type='text'){const wrap=document.createElement('label');wrap.className='field';const title=document.createElement('span');title.className='field-label';title.textContent=label;wrap.append(title);const input=document.createElement(type==='textarea'?'textarea':'input');if(type!=='textarea')input.type=type;input.name=key;input.value=state[key]||'';if(placeholders[key])input.placeholder=placeholders[key];if(['recipient','subject','intro_text'].includes(key)){input.required=true;title.append(Object.assign(document.createElement('em'),{textContent:'Required'}));}input.addEventListener('input',()=>edited(key,input.value));wrap.append(input);if(key==='free_sample_url'){const help=document.createElement('small');help.className='hint';help.textContent='Leave blank to use a reply-to email link.';wrap.append(help);}return wrap;}
function imageEditor(key,label){
 const box=document.createElement('div');box.className='image-box';
 const head=document.createElement('div');head.className='image-head';
 const img=document.createElement('img');img.alt=label;img.src=state[key]||'';
 const name=document.createElement('div'),strong=document.createElement('strong'),small=document.createElement('small');
 strong.textContent=label;small.textContent=state.sample_mode?'Demo image':state[key]?.startsWith('data:')?'Uploaded image':'PNG, JPEG or WebP · up to 5 MB';
 name.append(strong,small);head.append(img,name);box.append(head);
 const upload=document.createElement('input');upload.type='file';upload.accept='image/png,image/jpeg,image/webp';upload.setAttribute('aria-label','Upload '+label);
 upload.onchange=async()=>{
   const file=upload.files[0];if(!file)return;
   if(!['image/png','image/jpeg','image/webp'].includes(file.type)||file.size>5*1024*1024){toast('Choose a PNG, JPEG or WebP under 5 MB.');return;}
   try{const data=await readFile(file);if(!EmailStudio.url(data,true))throw Error('Invalid image');await new Promise((resolve,reject)=>{const check=new Image();check.onload=resolve;check.onerror=reject;check.src=data;});edited(key,data);draw();render();}catch{toast('This image could not be read. Try another PNG or JPEG.');}
 };
 box.append(upload);
 const link=document.createElement('details'),summary=document.createElement('summary');summary.textContent='Or use an image link';link.className='image-link';link.append(summary,field(key,'Public HTTPS image link','url'));box.append(link);
 return box;
}
function draw(){
 const nav=$('tabs');nav.replaceChildren();nav.hidden=true;
 const form=$('fields');form.replaceChildren();
 const leadSection=typeof leadFocusSection==='function'?leadFocusSection():null;if(leadSection)form.append(leadSection);
 const recipientSection=document.createElement('section');recipientSection.className='form-section';recipientSection.innerHTML='<div class="form-section-heading"><span>1</span><div><strong>Client & subject</strong><small>Who will receive this email?</small></div></div>';
 const clientRow=document.createElement('div');clientRow.className='field-grid';clientRow.append(field('brand_name','Client / brand (optional)'),field('recipient','Recipient email','email'));recipientSection.append(clientRow,field('subject','Email subject'));form.append(recipientSection);
 const messageSection=document.createElement('section');messageSection.className='form-section';messageSection.innerHTML='<div class="form-section-heading"><span>2</span><div><strong>Personal message</strong><small>Keep it relevant, clear and factual.</small></div></div>';messageSection.append(field('intro_text','Opening message','textarea'));form.append(messageSection);
 if(typeof servicesSection==='function')form.append(servicesSection());
 const visualSection=document.createElement('section');visualSection.className='form-section';visualSection.innerHTML='<div class="form-section-heading"><span>3</span><div><strong>Before & after visuals</strong><small>Replace both demo images before sending.</small></div></div>';
 const row=document.createElement('div');row.className='essential-images';row.append(imageEditor('before_image_url','Before image'),imageEditor('after_image_url','After concept'));visualSection.append(row);if(!state.no_visuals)form.append(visualSection);
 const sender=document.createElement('p');sender.className='sender-summary';sender.id='sender-summary';sender.textContent='From: '+state.sender_email;form.append(sender);
 const advanced=document.createElement('details');advanced.className='advanced-settings';
 const summary=document.createElement('summary');summary.textContent='Sender & template settings';advanced.append(summary);
 const content=document.createElement('div');content.className='advanced-content';
 const hiddenKeys=new Set(['brand_name','recipient','subject','intro_text',...(leadSection?['first_name','product_name','personalized_opportunity']:[])]);
 for(const [groupKey,group]of Object.entries(groups)){
   if(groupKey==='images')continue;
   const heading=document.createElement('h3');heading.textContent=groupKey==='brand'?'Sender, links & colors':groupKey==='message'?'Template text':'Optional personalization';content.append(heading);
   for(const args of group.fields||[])if(!hiddenKeys.has(args[0]))content.append(field(...args));
 }
 content.append(imageEditor('logo_png_url','Header logo'));advanced.append(content);form.append(advanced);
}
function readFile(file){return new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=reject;reader.readAsDataURL(file);});}
function download(name,content,type){const href=URL.createObjectURL(new Blob([content],{type}));const a=document.createElement('a');a.href=href;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(href),15000);}
const emailOk=s=>/^[^\s<>@,;\r\n]+@[^\s<>@,;\r\n]+\.[^\s<>@,;\r\n]+$/.test(s||'');
function verify(mode){if(!emailOk(state.recipient)||!emailOk(state.sender_email)){toast('Enter a valid single recipient and sender email in Recipient and Sender.');return false;}
 const demoTest=state.sample_mode===true&&state.footer_text?.startsWith('DEMO ONLY')&&/\b(demo|test)\b/i.test(state.subject);
 if(!state.subject.trim()||!state.sender_name.trim()){toast('Add a subject and sender name. Sender details are in Advanced settings.');return false;}
 if(mode==='send'&&!demoTest&&(state.product_name==='Your product'||state.brand_name==='Your brand')){toast('Replace the placeholder brand and product details before sending.');return false;}
 if(mode==='send'&&!demoTest&&(!state.personalized_opportunity.trim()||state.personalized_opportunity.startsWith('Add one specific'))){toast('Add one specific, factual observation about this client’s listing before sending. For an internal test, click Load demo test above.');return false;}
 if(state.subject.length>78){toast('Shorten the subject to 78 characters or fewer.');return false;}
 for(const key of ['logo_png_url','before_image_url','after_image_url']){if(mode==='send'&&key==='logo_png_url'&&state[key]==='assets/logo.png')continue;if(state.no_visuals&&key!=='logo_png_url')continue;if(!EmailStudio.url(state[key],true)){toast('Replace demo product images with HTTPS links or uploads.');return false;}}
 for(const key of ['website_url','portfolio_url','linkedin_url','free_sample_url'])if(state[key]&&!EmailStudio.url(state[key])){toast('Use HTTPS links (or mailto for the sample CTA). Check Sender links.');return false;}
 if(!state.intro_text.trim()){toast('Write your email in Your message before continuing.');return false;}
 if(mode==='copy'&&['logo_png_url',...(state.no_visuals?[]:['before_image_url','after_image_url'])].some(k=>state[k].startsWith('data:'))){toast('For Gmail copy, use public HTTPS image links. For uploaded images, download .eml instead.');return false;}
 if(mode==='send')return true;
 return confirm('Have you checked the company, recipient, product images, claims and all links? This prepares an email only. Nothing will be sent.');
}
$('fields').onsubmit=e=>e.preventDefault();
$('save').onclick=()=>{download('mr-graphar-project.json',JSON.stringify({version:1,state},null,2),'application/json');dirty=false;render();toast('Project downloaded. Keep it private if it contains contact details.');};
$('import').onclick=()=>$('import-file').click();
$('import-file').onchange=async e=>{const f=e.target.files[0];if(!f)return;if(f.size>24*1024*1024){toast('Project is too large. Maximum 24 MB.');return;}try{const project=JSON.parse(await f.text());if(project.version!==1||!project.state||typeof project.state!=='object')throw Error('Invalid project');const next={...defaults};for(const key of Object.keys(defaults)){if(typeof defaults[key]==='string'&&typeof project.state[key]==='string')next[key]=project.state[key];}next.demo=Boolean(project.state.demo);if(dirty&&!confirm('Replace your unsaved changes with this project?'))return;state=next;dirty=false;draw();render();toast('Project imported. Review before preparing an email.');}catch{toast('Could not import this file. Choose a project JSON exported by this editor.');}e.target.value='';};
$('reset').onclick=()=>{if(confirm('Reset all fields and images to the demo? Unsaved changes will be lost.')){state={...defaults};dirty=false;draw();render();}};
$('desktop').onclick=()=>device(false);$('mobile').onclick=()=>device(true);
function device(mobile){$('preview').style.width=mobile?'375px':'100%';for(const k of ['desktop','mobile']){$(k).classList.toggle('selected',k===(mobile?'mobile':'desktop'));$(k).setAttribute('aria-pressed',String(k===(mobile?'mobile':'desktop')));}}
$('help').onclick=()=>$('send-guide').showModal();$('close-help').onclick=()=>$('send-guide').close();
$('html').onclick=()=>{download('mr-graphar-email.html',template(),'text/html;charset=utf-8');toast('HTML downloaded. Preview exports may include demo or local images. Review before using in email.');};
$('eml').onclick=()=>{if(!verify('eml'))return;download('mr-graphar-draft.eml',EmailStudio.eml(template(),state),'message/rfc822');toast('Email file downloaded with uploaded images embedded. Open in a compatible mail app; it has NOT been sent.');};
$('copy').onclick=async()=>{if(!verify('copy'))return;try{if(!navigator.clipboard?.write||!window.ClipboardItem)throw Error('unsupported');const html=template();const doc=new DOMParser().parseFromString(html,'text/html');const text=doc.body.textContent;await navigator.clipboard.write([new ClipboardItem({'text/html':new Blob([html],{type:'text/html'}),'text/plain':new Blob([text],{type:'text/plain'})})]);toast('Copied. In Gmail, add the recipient and subject, then paste and review. Nothing has been sent.');$('send-guide').showModal();}catch{toast('Rich copy is unavailable or permission was denied. Download HTML, open it in a browser, and copy the rendered content into Gmail.');}};
window.addEventListener('beforeunload',e=>{if(dirty){e.preventDefault();e.returnValue='';}});
draw();render();
