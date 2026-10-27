'use strict';
async function loadReadyTest(){
  if(dirty&&!confirm('Load the ready-made test email? Save your project first if you want to keep your current edits.'))return;
  const button=$('ready-test');button.disabled=true;button.textContent='Loading images…';
  try{
    const images=await Promise.all(['logo.png','demo-before.png','demo-after.png'].map(async file=>{
      const response=await fetch('assets/'+file);if(!response.ok)throw Error('Image unavailable');
      return readFile(await response.blob());
    }));
    const connectedSender=window.SelectedMailConnection?.connected?window.SelectedMailConnection.email:state.sender_email;
    state={...defaults,sender_email:connectedSender,recipient:'niloyboss703@gmail.com',subject:'MR Graphar — HTML email design test',
      brand_name:'MR Graphar Demo',first_name:'Niloy',product_name:'Blue bottle — illustrative demo',category:'Product design demonstration',
      header_label:'DESIGN DEMONSTRATION',hero_title:'A simple product photo.',hero_highlight:'A new visual direction.',
      intro_text:'Hi Niloy, this is a test of the MR Graphar HTML email design. The bottle images below are generated examples, not a real client’s Amazon listing.',
      opportunity_title:'One product. Two ways to present it.',
      opportunity_body:'This demonstration compares a simple generated bottle image with a styled promotional concept. It shows a possible visual treatment, not a verified product listing or proven sales improvement.',
      personalized_opportunity:'For this demo, the concept uses a larger headline, a product-focused layout and visual callouts. Specifications printed inside the sample artwork are illustrative and have not been verified.',
      improvement_one:'Create a stronger visual hierarchy for the demonstration.',improvement_two:'Use readable headings and a clear product focal point.',improvement_three:'Coordinate color, spacing and callout styles.',
      offer_text:'For a real project, I can prepare a free sample concept using the actual product photos and verified product details.',
      offer_note:'This email is a design test only. It does not claim that a client listing has been reviewed.',
      cta_label:'Reply about this design →',portfolio_url:'https://mrgraphar.com',
      footer_text:'DEMO ONLY · Generated sample images · Not client work · Product claims in the sample artwork are unverified.',
      logo_png_url:images[0],before_image_url:images[1],after_image_url:images[2],demo:true,sample_mode:true};
    active='client';dirty=true;draw();render();if(typeof showCrmView==='function')showCrmView('compose');toast('Demo ready for niloyboss703@gmail.com. Review & send when ready. No email has been sent.');
  }catch{toast('Could not load the demo images. Refresh Office and try again. Your current message was kept.');}
  finally{button.disabled=false;button.textContent='Load demo test';}
}
const readyButton=document.createElement('button');readyButton.type='button';readyButton.id='ready-test';readyButton.className='quiet';readyButton.textContent='Load demo test';readyButton.onclick=loadReadyTest;
$('direct-send').before(readyButton);
if(new URLSearchParams(location.search).get('sample')==='ready')loadReadyTest();
