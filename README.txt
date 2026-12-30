SETUP (Ubuntu 24)
1. discord.com/developers > New Application > Bot > token copy karo (kisi ko mat bhejna).
2. OAuth2 > URL Generator: scopes "bot" + "applications.commands", permission "Send Messages". Us link se bot server mein add karo.
3. Server mein "Tester" naam ka role banao aur testers ko do.
4. Node 22 install karo (nodejs.org/en/download).
5. Is folder ko VPS par daalo, phir:
     npm install
     cp env-example.txt .env     (.env mein token, server ID, website ka players.js path likho)
     npm start
6. 24/7 chalane ke liye:
     sudo npm install -g pm2
     pm2 start npm --name wither-bot -- start
     pm2 save
     pm2 startup                 (jo command print ho, use bhi chalao)

Note: bot players.js ko khud likhta hai, usme haath se edit mat karo.
data.json ka backup rakho. .env website folder mein mat daalna.
