Extra sites on the SAB KUCH server
==================================
Caddy (the https front door) also reads every *.caddy file in this folder (see the last line of
deploy/server/Caddyfile). These files are written on the server itself, are git-ignored, and are not
part of SAB KUCH. With no files here, SAB KUCH works exactly as before.

Now used by: the petrol pump software demo (deploy/extra/pump-demo), which writes pumpdemo.caddy
for https://demo.<SITE_DOMAIN> and runs in its own Docker project "pumpdemo".
