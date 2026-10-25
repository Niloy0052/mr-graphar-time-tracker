'use strict';
const CRM_VIEWS=['overview','compose','tracker','conversations','templates'];
function showCrmView(view){
  if(!CRM_VIEWS.includes(view))view='overview';
  for(const name of CRM_VIEWS)$(name+'-panel').hidden=name!==view;
  for(const button of document.querySelectorAll('[data-crm-view]'))button.classList.toggle('active',button.dataset.crmView===view);
  if(view==='tracker'||view==='conversations')refreshSendHistory?.();
}
for(const button of document.querySelectorAll('[data-crm-view]'))button.onclick=()=>showCrmView(button.dataset.crmView);
for(const button of document.querySelectorAll('[data-go-compose]'))button.onclick=()=>showCrmView('compose');
const outreachTemplates={
  sample:{subject:'A visual suggestion for your {{product_name}} listing',intro_text:'Hi {{first_name}}, I’m {{sender_name}} from {{studio_name}}. I reviewed the {{product_name}} listing and noticed one opportunity to make the main benefit clearer at a glance.',offer_text:'If the observation is useful, I can share a concise visual direction tailored to the listing.',offer_note:'You can reply directly and I will send the details.'},
  improvement:{subject:'Suggestion for your Amazon listing visuals',intro_text:'Hi {{first_name}}, I reviewed the {{product_name}} listing. The product information is strong, though the image sequence could communicate the primary benefit more quickly on mobile.',offer_text:'I would be happy to outline a focused direction for improving the hierarchy and clarity of the images.',offer_note:'Please reply if you would like me to share it.'},
  followup:{subject:'Following up on my listing suggestion',intro_text:'Hi {{first_name}}, I’m following up on the visual suggestion I sent regarding the {{product_name}} listing.',offer_text:'If this is relevant to your current priorities, I would be glad to send the concise recommendation.',offer_note:'If not, no response is necessary.'}
};
for(const button of document.querySelectorAll('[data-template]'))button.onclick=()=>{
  const selected=outreachTemplates[button.dataset.template];if(!selected)return;
  state={...state,...selected};dirty=true;draw();render();showCrmView('compose');toast('Template applied. Personalize the client details before sending.');
};
showCrmView('overview');
