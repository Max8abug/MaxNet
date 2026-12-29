// Draws the pictures shown on the lit monitors. Usage: node screens.cjs <outdir>
const { chromium } = require("playwright");
const out = process.argv[2];
const crt = (color, bg, text) => `<body style="margin:0;width:1024px;height:768px;background:radial-gradient(${bg});color:${color};font:700 33px/1.36 'Liberation Mono','Courier New',monospace;white-space:pre;overflow:hidden"><div style="padding:58px 66px;text-shadow:0 0 14px ${color}">${text}</div>`;
const pages = {
  green: crt("#6dffa0", "#0b3a20,#04160b", `MAXNET NODE 04         ONLINE\n<div style="font-size:176px;line-height:1.5;letter-spacing:8px;margin-top:34px;text-align:center">SOCIAL</div>\nROOMS  MESSAGES  FRIENDS\n\nA:\\>█`),
  amber: crt("#ffb84d", "#402505,#170c01", `       ** ACCOUNT TERMINAL **\n<div style="font-size:156px;line-height:1.55;letter-spacing:6px;margin-top:40px;text-align:right">ACCOUNT</div>\n       SIGN IN   PROFILE\n       PICTURE   PASSWORD\n\n       READY █`),
  blue: crt("#dbe6ff", "#1c3fb0,#0b1f6e", `PLAY ►            SP 0:00:00\n<div style="font-size:172px;line-height:1.5;letter-spacing:6px;margin-top:40px;text-align:center">VIDEOS</div>\n   TAPE SHELF    CHANNEL 3\n\n   INSERT TAPE █`),
  // Only the night sky: the page draws the sign on it (components/VisitorSign.tsx).
  visitors: `<body style="margin:0;width:1024px;height:768px;background:radial-gradient(#4a1c86,#1c0a44 75%);overflow:hidden;position:relative">${
    Array.from({ length: 90 }, (_, i) => { const s = 3 + (i * 7) % 5; return `<i style="position:absolute;left:${(i * 397) % 1021}px;top:${(i * 211 + i * i * 13) % 761}px;width:${s}px;height:${s}px;background:${["#fff", "#ffd9f6", "#bfe4ff"][i % 3]}"></i>`; }).join("")}`,
  desktop: `<body style="margin:0;width:1024px;height:768px;background:#078583;font:700 26px Tahoma,'Liberation Sans',Arial;overflow:hidden;position:relative">
    ${["#f3e27a", "#e9eef0", "#9fd0ff", "#ffb6a3"].map((c, i) => `<i style="position:absolute;left:58px;top:${56 + i * 142}px;width:66px;height:54px;background:${c};border:3px solid #063b3a;box-shadow:6px 6px #0554"></i><i style="position:absolute;left:48px;top:${126 + i * 142}px;width:92px;height:13px;background:#dff"></i>`).join("")}
    <div style="position:absolute;left:236px;top:138px;width:610px;height:392px;background:#c6c6c3;border:5px solid;border-color:#fff #333 #333 #fff;box-shadow:14px 14px #0336"><div style="margin:6px;padding:9px 14px;background:linear-gradient(90deg,#000c80,#1080d0);color:#fff;font-size:34px">MaxNet</div><div style="text-align:center;font-size:58px;margin-top:58px">Enter desktop</div><div style="margin:42px auto;width:200px;padding:14px;text-align:center;font-size:38px;border:4px solid;border-color:#fff #333 #333 #fff">OK</div></div>
    <div style="position:absolute;left:0;right:0;bottom:0;height:78px;background:#c6c6c3;border-top:5px solid #fff"><div style="margin:9px 22px;width:138px;padding:8px;text-align:center;font-size:33px;border:4px solid;border-color:#fff #333 #333 #fff">Start</div></div>`,
};
(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1024, height: 768 } });
  for (const [name, html] of Object.entries(pages)) {
    await page.setContent(`<meta charset=utf-8>${html}`);
    await page.screenshot({ path: `${out}/screen-${name}.png` });
  }
  await browser.close();
})();
