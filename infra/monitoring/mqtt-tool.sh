#!/bin/sh
set -eu
case "$1" in
  publish)
    shift
    protocol="$1"; user="$2"; topic="$3"; payload="$4"
    if [ "$protocol" = tls ]; then
      set -- -p 8883 --cafile /rigata-ca/ca.crt
    else
      set -- -p 1883
    fi
    exec timeout 12 mosquitto_pub -h emqx "$@" -V mqttv5 -q 1 -u "$user" -P "$RIGATA_MQTT_TEST_PASSWORD" -t "$topic" -m "$payload"
    ;;
  subscribe)
    exec mosquitto_sub -h emqx -p 1883 -V mqttv5 -q 1 -W 12 -C 1 -u rigata-consumer -P "$RIGATA_CONSUMER_PASSWORD" -t 'rigata/data/+'
    ;;
  *) exit 2;;
esac
