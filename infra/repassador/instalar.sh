#!/usr/bin/env bash
# Repassador da API Quality — instala/atualiza num Ubuntu 24.04 limpo.
#   sudo bash instalar.sh repassador1            → nginx pronto (certificado provisório)
#   sudo bash instalar.sh repassador1 --https    → idem + certificado Let's Encrypt
#                                                  (aceita os termos deles; exige DNS apontado e portas 80/443)
# Pode rodar de novo à vontade: só regrava a configuração.
#
# O que ele faz: recebe GET em https://<nome>.cci.app.br/INTEGRACAO/... e repassa
# para web.qualityautomacao.com.br, sempre pelo IP fixo (IPv4) desta máquina.
# Não guarda chave, não grava a chave nem os parâmetros em log, não faz cache.
set -euo pipefail

NOME="${1:-}"; MODO="${2:-}"
[[ "$NOME" =~ ^repassador[0-9]+$ ]] || { echo "uso: sudo bash instalar.sh repassadorN [--https]"; exit 1; }
[[ $EUID -eq 0 ]] || { echo "rode com sudo"; exit 1; }
HOST="$NOME.cci.app.br"
export DEBIAN_FRONTEND=noninteractive NEEDRESTART_MODE=a

echo "== pacotes"
apt-get update -q
apt-get -y -q -o Dpkg::Options::=--force-confold upgrade
apt-get -y -q install nginx certbot ssl-cert unattended-upgrades curl
systemctl enable --now unattended-upgrades

echo "== nginx"
mkdir -p /var/www/acme
sed -i 's/worker_connections [0-9]*;/worker_connections 4096;/' /etc/nginx/nginx.conf
grep -q worker_rlimit_nofile /etc/nginx/nginx.conf || sed -i '1i worker_rlimit_nofile 16384;' /etc/nginx/nginx.conf
rm -f /etc/nginx/sites-enabled/default

CERT=/etc/ssl/certs/ssl-cert-snakeoil.pem; CHAVE=/etc/ssl/private/ssl-cert-snakeoil.key
if [[ -f /etc/letsencrypt/live/$HOST/fullchain.pem ]]; then
  CERT=/etc/letsencrypt/live/$HOST/fullchain.pem; CHAVE=/etc/letsencrypt/live/$HOST/privkey.pem
fi

escrever_conf() {
cat > /etc/nginx/sites-available/repassador <<NGINX
# Gerado por infra/repassador/instalar.sh — não editar à mão.
# Sem query string, sem cabeçalhos e sem IP de quem chamou.
log_format repassador '\$time_iso8601 \$request_method \$uri \$status \$body_bytes_sent t=\$request_time up=\$upstream_status';
limit_req_zone \$http_x_api_key zone=porchave:2m rate=50r/s;
server_tokens off;

server {
  listen 80 default_server; listen [::]:80 default_server;
  access_log off;
  location /.well-known/acme-challenge/ { root /var/www/acme; }
  location / { return 404; }
}

# Quem chega pelo IP ou por outro nome nem completa o TLS.
server {
  listen 443 ssl default_server; listen [::]:443 ssl default_server;
  ssl_reject_handshake on;
}

server {
  listen 443 ssl http2; listen [::]:443 ssl http2;
  server_name $HOST;
  ssl_certificate $CERT;
  ssl_certificate_key $CHAVE;
  ssl_protocols TLSv1.2 TLSv1.3;
  access_log /var/log/nginx/repassador.log repassador;
  error_log /var/log/nginx/repassador-erro.log crit;

  # Diz ao portal que a resposta passou por aqui (mesmo quando é erro da Quality).
  add_header X-Repassador $NOME always;
  add_header Cache-Control no-store always;

  location = /INTEGRACAO/_saude {
    default_type application/json;
    return 200 '{"repassador":"$NOME"}';
  }

  # Devolve o IP de quem chamou: o relatório de uso descobre assim por onde as
  # consultas diretas estão saindo (D49). Não chega à Quality.
  location = /INTEGRACAO/_ip {
    default_type application/json;
    return 200 '{"ip":"\$remote_addr"}';
  }

  location /INTEGRACAO/ {
    limit_except GET { deny all; }
    if (\$http_x_api_key = "") { return 401; }
    limit_req zone=porchave burst=500 nodelay;
    limit_req_status 429;

    # Os IPs da Quality (CloudFront) mudam: resolve em tempo de execução, só IPv4.
    resolver 127.0.0.53 valid=30s ipv6=off;
    set \$quality web.qualityautomacao.com.br;
    proxy_pass https://\$quality\$request_uri;
    proxy_http_version 1.1;
    proxy_ssl_server_name on;
    proxy_ssl_name web.qualityautomacao.com.br;
    proxy_ssl_verify on;
    proxy_ssl_verify_depth 4;
    proxy_ssl_trusted_certificate /etc/ssl/certs/ca-certificates.crt;

    # Só o necessário segue adiante: X-Forwarded-For e afins levariam os IPs
    # variáveis de volta para a Quality, que é o que queremos evitar.
    proxy_pass_request_headers off;
    proxy_pass_request_body off;
    proxy_set_header Host web.qualityautomacao.com.br;
    proxy_set_header Connection "";
    proxy_set_header x-api-key \$http_x_api_key;
    proxy_set_header Accept "application/json";
    proxy_set_header Accept-Encoding \$http_accept_encoding;
    proxy_set_header User-Agent "portal-cci";
    proxy_hide_header Set-Cookie;
    proxy_hide_header Cache-Control;

    proxy_connect_timeout 10s;
    proxy_read_timeout 115s;
    proxy_buffers 16 32k;
    proxy_buffer_size 32k;
    proxy_busy_buffers_size 64k;
    proxy_max_temp_file_size 0;   # dado de cliente nunca vai para o disco
  }

  location / { return 404; }
}
NGINX
ln -sf /etc/nginx/sites-available/repassador /etc/nginx/sites-enabled/repassador
nginx -t
systemctl enable nginx
systemctl reload-or-restart nginx
}
escrever_conf

if [[ "$MODO" == "--https" ]]; then
  echo "== certificado"
  certbot certonly --webroot -w /var/www/acme -d "$HOST" --non-interactive --agree-tos \
    --register-unsafely-without-email --keep-until-expiring --deploy-hook "systemctl reload nginx"
  CERT=/etc/letsencrypt/live/$HOST/fullchain.pem; CHAVE=/etc/letsencrypt/live/$HOST/privkey.pem
  escrever_conf
fi

echo "== teste local"
sleep 2
T() { curl -sk --resolve "$HOST:443:127.0.0.1" -o /dev/null -w "$1 → %{http_code} (esperado $2)\n" "${@:3}" || true; }
T saude 200 "https://$HOST/INTEGRACAO/_saude"
T sem-chave 401 "https://$HOST/INTEGRACAO/EMPRESAS"
T outro-caminho 404 "https://$HOST/qualquer"
T post 403 -X POST -H 'x-api-key: teste' "https://$HOST/INTEGRACAO/EMPRESAS"
T chave-invalida "400/401 da Quality" -H 'x-api-key: teste' "https://$HOST/INTEGRACAO/EMPRESAS?limite=1"
echo "IP de saída: $(curl -4 -s https://checkip.amazonaws.com)"
[[ -f /var/run/reboot-required ]] && echo "ATENÇÃO: precisa reiniciar para concluir as atualizações"
echo "== pronto"
