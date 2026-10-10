(() => {
  const $ = id => document.getElementById(id);
  async function call(options) {
    const result = await fetch('/api/admin/lead-requests', {credentials:'same-origin',...options});
    const data = await result.json();
    if (!result.ok) throw Error(data.error || 'Unable to load requests');
    return data;
  }
  async function load() {
    try {
      const data = await call(); $('lgRequests').replaceChildren();
      if (!data.requests.length) $('lgRequests').textContent = 'No requests yet. Save your first keyword above.';
      for (const request of data.requests) {
        const row=document.createElement('div');row.className='lg-request';
        const title=document.createElement('strong');title.textContent=request.keyword;
        const detail=document.createElement('p');detail.textContent=`${request.country} · Target ${request.target} unique companies · ${request.status}`;
        const time=document.createElement('small');time.textContent=new Date(request.created_at).toLocaleString();
        row.append(title,detail,time);$('lgRequests').append(row);
      }
    } catch(error) { $('lgRequests').textContent=error.message; }
  }
  window.addEventListener('lead-generation-open',load);
  $('lgRefresh').addEventListener('click',load);
  $('lgForm').addEventListener('submit',async event=>{
    event.preventDefault();const button=event.target.querySelector('button');button.disabled=true;
    try {
      await call({method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(Object.fromEntries(new FormData(event.target)))});
      $('lgFeedback').textContent='Saved. Awaiting worker connection; no emails sent.';await load();
    } catch(error) {$('lgFeedback').textContent=error.message;} finally {button.disabled=false;}
  });
})();
