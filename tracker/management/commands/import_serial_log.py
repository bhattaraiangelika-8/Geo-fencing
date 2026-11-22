"""Load a receiver's Serial-monitor log (like the field-test 'geo fence.txt') into the database.

The log has no clock, so timestamps are rebuilt as --start + n * --interval.
Packets may be "lat,lon" (current transmitter) or "id,lat,lon" (an id in the packet wins over --tag).

    python manage.py import_serial_log "geo fence.txt" --tag C1 --start "2026-11-20 14:00:00" --interval 1
"""
import re
from datetime import timedelta

from django.core.management.base import BaseCommand, CommandError
from django.db import transaction
from django.utils import timezone
from django.utils.dateparse import parse_datetime

from tracker.models import Animal


def parse_log(text):
    """Yield dicts (tag|None, lat, lon, rssi, snr, device_inside|None), one per valid packet."""
    for block in text.split("Received Packet:")[1:]:
        parts = [p.strip() for p in block.splitlines()[0].split(",")]
        tag = parts.pop(0) if len(parts) == 3 else None
        try:
            lat, lon = float(parts[0]), float(parts[1])
        except (IndexError, ValueError):
            continue
        if not (-90 <= lat <= 90 and -180 <= lon <= 180) or (lat == 0 and lon == 0):
            continue
        rssi = re.search(r"RSSI:\s*(-?\d+)", block)
        snr = re.search(r"SNR:\s*(-?[\d.]+)", block)
        status = re.search(r"STATUS:\s*(INSIDE|OUTSIDE)", block)
        yield {"tag": tag, "lat": lat, "lon": lon,
               "rssi": rssi and int(rssi[1]), "snr": snr and float(snr[1]),
               "device_inside": status and status[1] == "INSIDE"}


class Command(BaseCommand):
    help = "Import a LoRa receiver Serial log as readings with rebuilt timestamps."

    def add_arguments(self, p):
        p.add_argument("path")
        p.add_argument("--tag", required=True, help="Animal tag for packets that carry no id")
        p.add_argument("--start", required=True, help='Time of the first packet, e.g. "2026-11-20 14:00:00" (local time)')
        p.add_argument("--interval", type=float, default=1.0, help="Seconds between packets (transmitter send rate)")
        p.add_argument("--replace", action="store_true", help="Delete readings already stored in that time window")

    def handle(self, path, tag, start, interval, replace, **_):
        t0 = parse_datetime(start)
        if not t0:
            raise CommandError("--start must look like 2026-11-20 14:00:00")
        t0 = t0 if timezone.is_aware(t0) else timezone.make_aware(t0)
        with open(path, encoding="utf-8", errors="replace") as f:
            packets = list(parse_log(f.read()))
        if not packets:
            raise CommandError("No valid packets found")

        tags = {p["tag"] or tag for p in packets}
        animals = {a.tag: a for a in Animal.objects.select_related("fence").filter(tag__in=tags)}
        if missing := tags - animals.keys():
            raise CommandError(f"Register these tags in admin first: {', '.join(sorted(missing))}")

        end = t0 + timedelta(seconds=interval * (len(packets) - 1))
        with transaction.atomic():
            for a in animals.values():
                clash = a.readings.filter(received_at__range=(t0, end))
                if clash.exists() and not replace:
                    raise CommandError(f"{a.tag} already has {clash.count()} readings in that window. "
                                       "Use --replace to overwrite them.")
                clash.delete()
                a.alerts.filter(started_at__range=(t0, end)).delete()

            disagree = 0
            for i, p in enumerate(packets):
                r = animals[p["tag"] or tag].record(p["lat"], p["lon"], rssi=p["rssi"], snr=p["snr"], seq=i,
                                                    received_at=t0 + timedelta(seconds=interval * i))
                disagree += p["device_inside"] is not None and p["device_inside"] != r.inside

        self.stdout.write(f"Imported {len(packets)} readings for {', '.join(sorted(tags))}, "
                          f"{timezone.localtime(t0):%Y-%m-%d %H:%M:%S} to {timezone.localtime(end):%H:%M:%S}.")
        if disagree:
            # The server judges inside/outside against the fence stored in admin, not the receiver's hard-coded one.
            self.stdout.write(self.style.WARNING(
                f"{disagree} readings disagree with the receiver's INSIDE/OUTSIDE. Check the fence center/radius in admin."))
