(() => {
  const $ = id => document.getElementById(id);
  let selected=null;
  const steps=[
    {title:'নতুন lead খোঁজা',label:'LEAD SEARCH',help:'Keyword, country ও company সংখ্যা দাও। তারপর নিচের button চাপো।',tasks:['Unique Amazon seller খোঁজা','Company ও contact মিলিয়ে দেখা','Listing-এর ছবি দেখে design sample','Personalized email draft তৈরি']},
    {title:'আগের lead-এর contact যাচাই',label:'CONTACT CHECK',help:'যে lead আগে আছে তার Sheet link বা company / product links দাও। নতুন seller search হবে না।',tasks:['দেওয়া lead-এর company ও contact মিলিয়ে দেখা','Listing design review','Design sample ও email draft']},
    {title:'Product-এর design sample',label:'DESIGN SAMPLE',help:'যাচাই করা lead-এর Sheet / product links দাও। আগে পরিচয় মিলিয়ে actual ছবি দেখে design হবে।',tasks:['দেওয়া product ও company পরিচয় মিলিয়ে দেখা','Actual ছবির design review','Sample concept ও email draft']},
    {title:'Personalized email draft',label:'EMAIL DRAFT',help:'Company, contact ও product-এর Sheet / links দাও। Approved design link থাকলে অতিরিক্ত নির্দেশনায় দাও।',tasks:['Company ও email match নিশ্চিত করা','দেওয়া তথ্য দিয়ে personalized draft','তুমি review করবে — email পাঠানো হবে না']}
  ];
  function chooseStep(step){
    const info=steps[step-1];$('lgStartStep').value=step;$('lgStepLabel').textContent=`STEP 0${step} · ${info.label}`;$('lgFormTitle').textContent=info.title;$('lgInputHelp').textContent=info.help;
    $('lgSourceLabel').hidden=step===1;$('lgSource').required=step>1;
    $('lgNextSteps').replaceChildren(...info.tasks.map(text=>node('li',text)));
    for(const button of $('lgSteps').querySelectorAll('[data-step]')){const active=Number(button.dataset.step)===step;button.classList.toggle('is-selected',active);button.setAttribute('aria-pressed',String(active));}
  }
  for(const button of $('lgSteps').querySelectorAll('[data-step]'))button.onclick=()=>chooseStep(Number(button.dataset.step));
  async function call(options,suffix='') {
    const result = await fetch('/api/admin/lead-requests'+suffix, {credentials:'same-origin',...options});
    const data = await result.json();
    if (!result.ok) throw Error(data.error || 'Unable to load requests');
    return data;
  }
  async function load() {
    try {
      const data = await call(); $('lgRequests').replaceChildren();
      $('lgRestoreHistory').hidden=!data.archivedCount;$('lgClearHistory').disabled=!data.requests.length;
      if (!data.requests.length) $('lgRequests').textContent = 'এখন কোনো কাজ নেই। উপরে ধাপ বেছে শুরু করো।';
      for (const request of data.requests) {
        const row=document.createElement('div');row.className='lg-request';
        const title=document.createElement('strong');title.textContent=request.keyword;
        const labels={Saved:'সেভ করা',Queued:'Agent-এর অপেক্ষায়',Processing:'কাজ চলছে',Complete:'Draft কাজ শেষ',Partial:'আংশিক হয়েছে',Failed:'কাজ থেমেছে'};
        const detail=document.createElement('p');detail.textContent=`ধাপ ${request.start_step||1} থেকে · ${request.country} · ${request.target} company · ${labels[request.status]||request.status}`;
        const time=document.createElement('small');time.textContent=new Date(request.created_at).toLocaleString();
        row.append(title,detail,time);
        const view=document.createElement('button');view.type='button';view.className='secondary-button';view.textContent='Progress ও ফলাফল দেখো';view.onclick=()=>showResults(request.id).catch(error=>{$('lgFeedback').textContent=error.message;});row.append(view);
        if(['Saved','Awaiting worker','Failed'].includes(request.status)){
          const run=document.createElement('button');run.type='button';run.className='primary-button';run.textContent='Run';run.onclick=async()=>{run.disabled=true;try{await update('/'+request.id+'/run',{});await load();await showResults(request.id);}catch(error){$('lgFeedback').textContent=error.message;}finally{run.disabled=false;}};row.append(run);
        }
        $('lgRequests').append(row);
      }
    } catch(error) { $('lgRequests').textContent=error.message; }
  }
  window.addEventListener('lead-generation-open',load);
  $('lgRefresh').addEventListener('click',load);
  async function changeHistory(archive){
    const button=$(archive?'lgClearHistory':'lgRestoreHistory');button.disabled=true;
    try{const data=await update(archive?'/archive-history':'/restore-history',{});selected=null;$('lgResultPanel').hidden=true;$('lgHistoryFeedback').textContent=archive?`${data.changed}টি history সরানো হয়েছে। Sheet-এর lead অক্ষত আছে; চাইলে ফিরিয়ে আনতে পারো।`:`${data.changed}টি history ফিরেছে।`;await load();}
    catch(error){$('lgHistoryFeedback').textContent=error.message;button.disabled=false;}
  }
  $('lgClearHistory').onclick=()=>changeHistory(true);
  $('lgRestoreHistory').onclick=()=>changeHistory(false);
  $('lgForm').addEventListener('submit',async event=>{
    event.preventDefault();const button=$('lgStart');button.disabled=true;
    try {
      const saved=await call({method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(Object.fromEntries(new FormData(event.target)))});
      selected=saved.request.id;await update('/'+selected+'/run',{});
      $('lgFeedback').textContent='Request queue-তে গেছে। Agent কাজ শুরু করলে progress দেখাবে। কোনো email পাঠানো হয়নি।';await load();await showResults(selected);
    } catch(error) {$('lgFeedback').textContent=error.message;} finally {button.disabled=false;}
  });
  const node=(tag,text)=>{const el=document.createElement(tag);el.textContent=text;return el;};
  const update=(suffix,data)=>call({method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)},suffix);
  async function showResults(id){
    selected=id;const data=await call({},'/'+id+'/results');if(selected!==id)return;
    $('lgResultPanel').hidden=false;$('lgResultTitle').textContent=data.request.keyword+' · '+data.request.status;
    $('lgProgress').value=data.request.progress||0;$('lgStage').textContent=data.request.stage||'Waiting';$('lgLease').value=data.request.lease||'';
    $('lgEvents').replaceChildren(...(data.request.events||[]).slice(-6).map(e=>node('p',new Date(e.time).toLocaleString()+' — '+e.message)));
    $('lgResults').replaceChildren();if(!data.results.length)$('lgResults').textContent='No lead results saved yet.';
    for(const lead of data.results){
      const card=node('article','');card.className='lg-result';card.append(node('h4',lead.company),node('p',`${lead.qualification} · ${lead.delivery_status} · Sheet: ${lead.sheet_status}`),node('p',lead.email||'LinkedIn only — no email'));
      for(const [label,url] of [['Website',lead.website],['Contact evidence',lead.contact_source],['Amazon',lead.amazon_url],['LinkedIn',lead.linkedin],['Sheet',lead.sheet_url]])if(url){const a=node('a',label);a.href=url;a.target='_blank';a.rel='noopener noreferrer';card.append(a,node('span',' · '));}
      card.append(node('p','Listing review: '+(lead.review||'Not reviewed')),node('p','Design direction: '+(lead.design_brief||'Not prepared')));
      if(lead.image_url){const img=document.createElement('img');img.src=lead.image_url;img.alt='Design concept for '+lead.company;card.append(img);}
      const upload=node('label','Upload design PNG');const file=document.createElement('input');file.type='file';file.accept='image/png';upload.append(file);card.append(upload);
      file.onchange=async()=>{if(!file.files[0])return;try{await call({method:'POST',headers:{'Content-Type':'image/png'},body:file.files[0]},'/'+id+'/image/'+lead.id);await showResults(id);}catch(e){$('lgFeedback').textContent=e.message;}};
      const preview=document.createElement('details');preview.append(node('summary','Personalized email draft'),node('p',`From: ${lead.sender} · To: ${lead.email||'Unavailable'}`),node('strong',lead.email_subject||'No subject yet'),node('pre',lead.email_body||'Draft not prepared'));card.append(preview);$('lgResults').append(card);
    }
  }
  $('lgClaim').onclick=async()=>{if(!selected)return;try{await update('/'+selected+'/claim',{});await load();await showResults(selected);$('lgAgentFeedback').textContent='Processing lease acquired.';}catch(e){$('lgAgentFeedback').textContent=e.message;}};
  $('lgApply').onclick=async()=>{if(!selected)return;try{const payload=JSON.parse($('lgPayload').value);payload.lease=$('lgLease').value;await update('/'+selected+'/'+$('lgAction').value,payload);await load();await showResults(selected);$('lgAgentFeedback').textContent='Saved.';}catch(e){$('lgAgentFeedback').textContent=e.message;}};
})();
