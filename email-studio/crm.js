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
  sample:{subject:'A free visual sample for your {{product_name}} listing',intro_text:'Hi {{first_name}}, I’m {{sender_name}} from {{studio_name}}. I reviewed your {{product_name}} listing and saw an opportunity to make the product benefits clearer at a glance.',offer_text:'If you’re open to it, I can create one free sample concept for {{product_name}} so you can review the direction before deciding anything.',offer_note:'No call required — reply “sample” and I’ll prepare the first direction.'},
  improvement:{subject:'A visual improvement idea for your Amazon listing',intro_text:'Hi {{first_name}}, I noticed your {{product_name}} listing has strong product information, but the image sequence could communicate the main benefit more quickly on mobile.',offer_text:'I can share a focused visual direction showing how I would improve the image hierarchy and make the key benefits easier to understand.',offer_note:'If useful, reply and I’ll send a concise recommendation.'},
  followup:{subject:'Quick follow-up on the visual idea I shared',intro_text:'Hi {{first_name}}, just following up on the visual idea I shared for your {{product_name}} listing. I know inboxes get busy, so I wanted to keep this brief.',offer_text:'If improving the listing visuals is still relevant, I’d be happy to prepare a simple first direction for you.',offer_note:'No pressure — a quick yes or no is completely fine.'}
};
for(const button of document.querySelectorAll('[data-template]'))button.onclick=()=>{
  const selected=outreachTemplates[button.dataset.template];if(!selected)return;
  state={...state,...selected};dirty=true;draw();render();showCrmView('compose');toast('Template applied. Personalize the client details before sending.');
};
showCrmView('overview');
