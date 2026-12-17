(function(root){
 'use strict';
 const cleanHeader=s=>String(s||'').replace(/[\r\n\x00-\x1f\x7f]/g,' ').trim();
 const defaultBookingUrl='https://calendar.google.com/calendar/appointments/schedules/AcZssZ0O_fL6nAN5P3P0reMMwKNAQe7w5P2Ne50WFNPbW5SC-YNPjSYKsxt60ffi2v0IdQqigF_Gvwzk';
 const escape=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 function url(value,image=false){const s=String(value||'').trim();if(image&&/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=\r\n]+$/.test(s))return s;try{const u=new URL(s);return (u.protocol==='https:'||(!image&&u.protocol==='mailto:'))?u.href:'';}catch{return '';}}
 function render(template,state){const data={...state,first_name:state.first_name||`${state.brand_name||'Brand'} team`,website_display:state.website_url||'',free_sample_url:state.free_sample_url||`mailto:${cleanHeader(state.sender_email)}`,footer_text:state.footer_text||''};
   for(const key of ['intro_text','offer_text','hero_title','hero_highlight','personalized_opportunity','footer_text'])if(data[key])data[key]=String(data[key]).replace(/\{\{(first_name|brand_name|product_name|category|sender_name|studio_name)\}\}/g,(_,k)=>String(data[k]||''));
   for(const key of ['logo_png_url','before_image_url','after_image_url'])data[key]=url(data[key],true);
   for(const key of ['website_url','portfolio_url','linkedin_url','free_sample_url'])data[key]=url(data[key]);
   let out=template.replace(/\{\{([a-z_]+)\}\}/g,(_,key)=>escape(data[key]||''));
   const bookingUrl=url(state.booking_url??defaultBookingUrl);
   const ctaIndex=out.indexOf('<a class="cta"');
   const tableIndex=ctaIndex<0?-1:out.lastIndexOf('<table role="presentation">',ctaIndex);
   if(bookingUrl.startsWith('https:')&&tableIndex>=0){
     const booking=`<p style="margin:0 0 12px;"><a class="cta booking-cta" href="${escape(bookingUrl)}" target="_blank" rel="noopener noreferrer" style="display:inline-block;padding:15px 22px;border-radius:10px;background:#2f6bff;color:#ffffff;font-size:14px;font-weight:800;">Book a Call →</a></p><p style="margin:0 0 18px;font-size:12px;line-height:19px;color:#596579;">Free 30-minute Google Meet consultation · Saturday–Thursday, 9 AM–7 PM Bangladesh time (UTC+6).</p>`;
     out=out.slice(0,tableIndex)+booking+out.slice(tableIndex);
   }
   for(const [original,key]of [['#2f6bff','accent'],['#b8ff44','highlight'],['#061a33','navy']]){const color=/^#[a-fA-F0-9]{6}$/.test(state[key])?state[key]:original;out=out.replaceAll(original,color);}
   return out;
 }
 function base64(s){const bytes=new TextEncoder().encode(s);let str='';for(const byte of bytes)str+=String.fromCharCode(byte);return btoa(str);}
 function wrap64(s){return s.match(/.{1,76}/g)?.join('\r\n')||'';}
 function eml(html,state){const boundary='mrgraphar-related-'+Date.now(),alt=boundary+'-alt';const attachments=[];
   html=html.replace(/src="data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/=\r\n]+)"/g,(_,type,data)=>{const id='image-'+attachments.length+'@mrgraphar';attachments.push({type,data,id});return `src="cid:${id}"`;});
   const enc=s=>'=?UTF-8?B?'+base64(cleanHeader(s))+'?=';
   const text=[state.intro_text,state.personalized_opportunity,state.offer_text,state.sender_name,state.sender_email,state.website_url].filter(Boolean).join('\n\n').replace(/\{\{(first_name|brand_name|product_name|category|sender_name|studio_name)\}\}/g,(_,key)=>String(key==='first_name'?(state.first_name||`${state.brand_name} team`):(state[key]||'')));
   const lines=['X-Unsent: 1','MIME-Version: 1.0',`To: ${cleanHeader(state.recipient)}`,`From: ${enc(state.sender_name)} <${cleanHeader(state.sender_email)}>`,`Subject: ${enc(state.subject)}`,`Content-Type: multipart/related; boundary="${boundary}"`,'',`--${boundary}`,`Content-Type: multipart/alternative; boundary="${alt}"`,'',`--${alt}`,'Content-Type: text/plain; charset=UTF-8','Content-Transfer-Encoding: base64','',wrap64(base64(text)),`--${alt}`,'Content-Type: text/html; charset=UTF-8','Content-Transfer-Encoding: base64','',wrap64(base64(html)),`--${alt}--`];
   for(const a of attachments)lines.push(`--${boundary}`,`Content-Type: image/${a.type}`,`Content-ID: <${a.id}>`,`Content-Disposition: inline; filename="${a.id.split('@')[0]}.${a.type}"`,'Content-Transfer-Encoding: base64','',wrap64(a.data.replace(/\s/g,'')));
   lines.push(`--${boundary}--`,'');return lines.join('\r\n');
 }
 const api={escape,url,render,eml,cleanHeader,defaultBookingUrl};root.EmailStudio=api;if(typeof module!=='undefined')module.exports=api;
})(typeof window==='undefined'?globalThis:window);
