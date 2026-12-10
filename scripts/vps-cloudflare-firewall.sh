#!/usr/bin/env bash
# ==============================================================================
# C4TALOGO / R4TLABS VPS — Cloudflare-Only Firewall for Docker Swarm (80 & 443)
# ==============================================================================
# Restringe los puertos 80/443 en la cadena DOCKER-USER exclusivamente a los
# rangos IP oficiales de Cloudflare, sin afectar SSH (22), ni tráfico interno
# de Docker Swarm, ni conexiones salientes de los contenedores.
#
# Uso en el VPS:
#   sudo bash /usr/local/sbin/cf-firewall.sh          # Aplicar reglas
#   sudo bash /usr/local/sbin/cf-firewall.sh rollback # Revertir en 1 segundo
# ==============================================================================
set -euo pipefail

if [[ "${1:-}" == "rollback" ]]; then
  echo "[cf-firewall] Revirtiendo cadena DOCKER-USER..."
  iptables -F DOCKER-USER
  iptables -A DOCKER-USER -j RETURN
  if ip6tables -L DOCKER-USER >/dev/null 2>&1; then
    ip6tables -F DOCKER-USER
    ip6tables -A DOCKER-USER -j RETURN
  fi
  echo "[cf-firewall] Rollback completado."
  exit 0
fi

IFACE="$(ip route | awk '/default/ {print $5; exit}')"
if [[ -z "$IFACE" ]]; then
  echo "[cf-firewall] ERROR: No se pudo detectar la interfaz de red pública." >&2
  exit 1
fi

echo "[cf-firewall] Interfaz pública detectada: $IFACE"

# Descargar rangos oficiales de Cloudflare y validar ANTES de tocar iptables
CF_IPV4="$(curl -fsS --max-time 10 https://www.cloudflare.com/ips-v4)"
COUNT_V4="$(printf '%s\n' "$CF_IPV4" | grep -cE '^[0-9]+\.[0-9]+\.[0-9]+\.[0-9]+/[0-9]+$' || true)"
if [[ "$COUNT_V4" -lt 10 ]]; then
  echo "[cf-firewall] ERROR: Solo se obtuvieron $COUNT_V4 rangos IPv4 de Cloudflare. Abortando sin tocar iptables." >&2
  exit 1
fi

CF_IPV6="$(curl -fsS --max-time 10 https://www.cloudflare.com/ips-v6 || true)"
COUNT_V6="$(printf '%s\n' "$CF_IPV6" | grep -c ':' || true)"

echo "[cf-firewall] Rangos descargados: $COUNT_V4 IPv4, $COUNT_V6 IPv6."

# Aplicar reglas IPv4 en DOCKER-USER
iptables -F DOCKER-USER
iptables -A DOCKER-USER -m conntrack --ctstate ESTABLISHED,RELATED -j RETURN
while IFS= read -r cidr; do
  [[ -z "$cidr" ]] && continue
  iptables -A DOCKER-USER -i "$IFACE" -p tcp -m multiport --dports 80,443 -s "$cidr" -j RETURN
done <<< "$CF_IPV4"
iptables -A DOCKER-USER -i "$IFACE" -p tcp -m multiport --dports 80,443 -j DROP
iptables -A DOCKER-USER -j RETURN

# Aplicar reglas IPv6 en DOCKER-USER si la cadena existe
if [[ "$COUNT_V6" -ge 5 ]] && ip6tables -L DOCKER-USER >/dev/null 2>&1; then
  ip6tables -F DOCKER-USER
  ip6tables -A DOCKER-USER -m conntrack --ctstate ESTABLISHED,RELATED -j RETURN
  while IFS= read -r cidr6; do
    [[ -z "$cidr6" ]] && continue
    ip6tables -A DOCKER-USER -i "$IFACE" -p tcp -m multiport --dports 80,443 -s "$cidr6" -j RETURN
  done <<< "$CF_IPV6"
  ip6tables -A DOCKER-USER -i "$IFACE" -p tcp -m multiport --dports 80,443 -j DROP
  ip6tables -A DOCKER-USER -j RETURN
  echo "[cf-firewall] Reglas IPv6 aplicadas."
fi

echo "[cf-firewall] Reglas DOCKER-USER (IPv4) activas:"
iptables -L DOCKER-USER -n --line-numbers
