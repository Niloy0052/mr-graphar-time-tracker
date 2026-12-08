'use strict';
const CRM_VIEWS=['overview','compose','tracker','conversations','templates'];
function showCrmView(view){
  if(!CRM_VIEWS.includes(view))view='overview';
  for(const name of CRM_VIEWS)$(name+'-panel').hidden=name!==view;
  for(const button of document.querySelectorAll('[data-crm-view]')){
    const active=button.dataset.crmView===view;button.classList.toggle('active',active);
    if(active)button.setAttribute('aria-current','page');else button.removeAttribute('aria-current');
  }
  $('direct-send').hidden=view!=='compose';
  if(view==='tracker'||view==='conversations')refreshSendHistory?.();
}
for(const button of document.querySelectorAll('[data-crm-view]'))button.onclick=()=>showCrmView(button.dataset.crmView);
for(const button of document.querySelectorAll('[data-go-compose]'))button.onclick=()=>showCrmView('compose');
for(const button of document.querySelectorAll('[data-status-view]'))button.onclick=()=>{
  $('history-filter').value=button.dataset.statusView;$('history-search').value='';showCrmView('tracker');renderHistory();
};
const outreachTemplates={
  sample:{subject:'A visual suggestion for your {{product_name}} listing',intro_text:'Hi {{first_name}}, I’m {{sender_name}} from {{studio_name}}. I reviewed the {{product_name}} listing and noticed one opportunity to make the main benefit clearer at a glance.',offer_text:'If the observation is useful, I can share a concise visual direction tailored to the listing.',offer_note:'You can reply directly and I will send the details.'},
  improvement:{subject:'Suggestion for your Amazon listing visuals',intro_text:'Hi {{first_name}}, I reviewed the {{product_name}} listing. The product information is strong, though the image sequence could communicate the primary benefit more quickly on mobile.',offer_text:'I would be happy to outline a focused direction for improving the hierarchy and clarity of the images.',offer_note:'Please reply if you would like me to share it.'},
  publisher:{subject:'A cover idea for {{brand_name}}',no_visuals:true,header_label:'BOOK COVER DESIGN',hero_title:'Covers that sell the story.',hero_highlight:'Clear at thumbnail size, true to the book.',sender_role:'Book cover & publishing designer',intro_text:'Hi {{first_name}}, I’m {{sender_name}} from {{studio_name}}. I design book covers and marketing graphics for independent publishers, and I spent some time with the {{brand_name}} list.',opportunity_title:'One idea for your next releases',opportunity_body:'Most readers first meet a cover as a small thumbnail on a phone, so the title and the mood have to work at that size.',improvement_one:'Titles that stay readable at thumbnail size.',improvement_two:'A consistent series look across your list.',improvement_three:'Matching graphics for social posts and retailer pages.',offer_text:'If it is useful, I can make a free sample concept for one upcoming title.',offer_note:'Just reply to this email and tell me which book.',cta_label:'Reply for a free concept →',footer_text:'MR Graphar · Book cover and publishing design'},
  brand:{subject:'A product image idea for {{brand_name}}',no_visuals:true,header_label:'PRODUCT & BRAND DESIGN',hero_title:'A clearer visual story for your products.',hero_highlight:'Built for how customers shop on mobile.',sender_role:'Product & brand designer',intro_text:'Hi {{first_name}}, I’m {{sender_name}} from {{studio_name}}. I design product images and social graphics for independent brands, and I had a look through the {{brand_name}} store.',opportunity_title:'One quick idea for your store',opportunity_body:'Shoppers decide in a few seconds, often on a phone, so the main benefit of each product needs to be visible without zooming in.',improvement_one:'Lifestyle and detail images that show scale and texture.',improvement_two:'Clean, consistent product images across the whole range.',improvement_three:'Ready-made graphics for Instagram and launches.',offer_text:'If it is useful, I can make one free sample image for a product of your choice.',offer_note:'Reply to this email and tell me which product.',cta_label:'Reply for a free sample →',footer_text:'MR Graphar · Product and brand design'},
  followup:{subject:'Following up on my listing suggestion',intro_text:'Hi {{first_name}}, I’m following up on the visual suggestion I sent regarding the {{product_name}} listing.',offer_text:'If this is relevant to your current priorities, I would be glad to send the concise recommendation.',offer_note:'If not, no response is necessary.'}
};
for(const button of document.querySelectorAll('[data-template]'))button.onclick=()=>{
  if(button.dataset.template==='followup'){
    $('history-filter').value='followup';showCrmView('tracker');renderHistory();toast('Open a follow-up item and reply inside the existing Gmail conversation.');return;
  }
  const selected=outreachTemplates[button.dataset.template];if(!selected)return;
  const fill=value=>String(value).replace(/\{\{(first_name|brand_name|product_name|category|sender_name|studio_name)\}\}/g,(_,key)=>key==='first_name'?(state.first_name||state.brand_name+' team'):(state[key]||''));
  window.leadSubjectBase=selected.subject;
  state={...state,no_visuals:false,...selected,subject:fill(selected.subject)};if(typeof reapplyLead==='function')reapplyLead();dirty=true;draw();render();showCrmView('compose');toast(typeof currentLead!=='undefined'&&currentLead?'Template applied to this lead and the next ones.':'Template applied. Personalize the client details before sending.');
};
showCrmView('overview');
