import fs from 'node:fs'
const assets={}
for(const [name,type] of Object.entries({'index.html':'text/html; charset=utf-8','style.css':'text/css','app.js':'text/javascript','app.webmanifest':'application/manifest+json','sw.js':'text/javascript','icon.png':'image/png','small.png':'image/png'})){
 assets[name==='index.html'?'':name]=[type,fs.readFileSync(name,type==='image/png'?'base64':'utf8')]
}
fs.mkdirSync('dist/server',{recursive:true})
fs.mkdirSync('dist/.openai',{recursive:true})
fs.copyFileSync('.openai/hosting.json','dist/.openai/hosting.json')
fs.writeFileSync('dist/server/index.js',fs.readFileSync('server.mjs','utf8')+'\nconst assets='+JSON.stringify(assets))
