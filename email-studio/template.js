window.EMAIL_TEMPLATE = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <meta name="x-apple-disable-message-reformatting">
  <title>{{subject}}</title>
  <style>
    body{margin:0;padding:0;background:#f4f6f8;font-family:Arial,Helvetica,sans-serif;color:#172033}
    table{border-collapse:collapse;border-spacing:0}img{border:0;display:block;max-width:100%}a{text-decoration:none}
    @media(max-width:620px){.shell{width:100%!important}.pad{padding-left:22px!important;padding-right:22px!important}.visual{display:block!important;width:100%!important;padding:0 0 12px!important}}
  </style>
</head>
<body style="margin:0;padding:0;background:#f4f6f8;font-family:Arial,Helvetica,sans-serif;color:#172033">
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent">A concise visual idea for {{brand_name}}.</div>
  <table role="presentation" width="100%" style="width:100%;background:#f4f6f8">
    <tr><td align="center" style="padding:24px 10px">
      <table role="presentation" width="620" class="shell" style="width:620px;max-width:620px;background:#fff;border:1px solid #e2e7ec;border-radius:14px;overflow:hidden">
        <tr><td class="pad" style="padding:22px 38px 18px;border-bottom:1px solid #edf0f3">
          <table role="presentation" width="100%"><tr>
            <td><img src="{{logo_png_url}}" data-image="logo_png_url" width="58" alt="{{studio_name}}" style="width:58px;height:auto"></td>
            <td align="right" style="font-size:12px;color:#687386">{{sender_name}}<br><span style="font-size:11px">{{sender_role}}</span></td>
          </tr></table>
        </td></tr>
        <tr><td class="pad" style="padding:30px 38px 16px">
          <p style="margin:0 0 16px;font-size:16px;line-height:25px;color:#263248">{{intro_text}}</p>
          <h1 style="margin:0 0 12px;font-size:24px;line-height:31px;letter-spacing:-.4px;color:#172033">{{opportunity_title}}</h1>
          <p style="margin:0;font-size:15px;line-height:24px;color:#566174">{{opportunity_body}}</p>
          <p style="margin:16px 0 0;padding:13px 15px;border-left:3px solid #2f6bff;background:#f5f8fc;font-size:14px;line-height:22px;color:#35445b"><strong>What I noticed:</strong> {{personalized_opportunity}}</p>
        </td></tr>
        <tr data-visual-section><td class="pad" style="padding:18px 38px 8px">
          <table role="presentation" width="100%"><tr>
            <td class="visual" width="50%" valign="top" style="padding-right:6px"><img src="{{before_image_url}}" data-image="before_image_url" width="260" alt="Current listing visual" style="width:100%;height:auto;border:1px solid #e1e6eb;border-radius:10px"><p style="margin:7px 0 0;font-size:11px;color:#7a8493">Current visual</p></td>
            <td class="visual" width="50%" valign="top" style="padding-left:6px"><img src="{{after_image_url}}" data-image="after_image_url" width="260" alt="Suggested visual direction" style="width:100%;height:auto;border:1px solid #e1e6eb;border-radius:10px"><p style="margin:7px 0 0;font-size:11px;color:#7a8493">Suggested direction</p></td>
          </tr></table>
        </td></tr>
        <tr><td class="pad" style="padding:22px 38px 30px">
          <p style="margin:0 0 10px;font-size:15px;line-height:24px;color:#445064">{{offer_text}}</p>
          <p style="margin:0;font-size:13px;line-height:21px;color:#687386">{{offer_note}}</p>
        </td></tr>
        <tr><td class="pad" style="padding:20px 38px;background:#f8fafc;border-top:1px solid #edf0f3">
          <table role="presentation" width="100%"><tr>
            <td valign="top"><strong style="font-size:14px;color:#172033">{{sender_name}}</strong><div style="margin-top:4px;font-size:12px;line-height:19px;color:#687386">{{studio_name}}<br>{{sender_role}}</div></td>
            <td align="right" valign="top" style="font-size:12px;line-height:20px"><a href="mailto:{{sender_email}}" style="color:#245fc7">{{sender_email}}</a><br><a data-optional href="{{website_url}}" style="color:#245fc7">{{website_display}}</a></td>
          </tr></table>
        </td></tr>
      </table>
      <p style="margin:12px 0 0;font-size:10px;color:#9aa2ad">Sent individually by {{sender_name}} · No automated tracking pixels</p>
    </td></tr>
  </table>
</body>
</html>`;
