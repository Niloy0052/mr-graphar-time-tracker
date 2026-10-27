import nodemailer from 'nodemailer';

// Deliberately fixed provider: no user-controlled hosts, ports, files or URLs.
export async function hostingerSmtp({email,password,raw,recipient,verifyOnly=false}) {
  const transport = nodemailer.createTransport({
    host:'smtp.hostinger.com',port:465,secure:true,
    auth:{user:email,pass:password},
    tls:{minVersion:'TLSv1.2',rejectUnauthorized:true,servername:'smtp.hostinger.com'},
    connectionTimeout:15000,greetingTimeout:15000,socketTimeout:45000,
    logger:false,debug:false,disableFileAccess:true,disableUrlAccess:true,
  });
  try {
    if(verifyOnly){await transport.verify();return {verified:true};}
    if(!Buffer.isBuffer(raw))throw Error('MIME buffer required');
    const result=await transport.sendMail({envelope:{from:email,to:[recipient]},raw,disableFileAccess:true,disableUrlAccess:true});
    if(!result.accepted?.some(address=>String(address).toLowerCase()===recipient.toLowerCase()))throw Error('Recipient not accepted');
    return {message_id:result.messageId || raw.toString().match(/^Message-ID: (.+)$/m)?.[1]?.trim() || 'SMTP accepted'};
  } finally {transport.close();}
}
