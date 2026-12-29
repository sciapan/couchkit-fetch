"""One request per process. Credentials arrive through stdin."""
import base64
import json
import subprocess
import sys
from pathlib import Path
from urllib.error import HTTPError
from urllib.parse import urlsplit
from xml.etree import ElementTree

sys.path.insert(0, str(Path(__file__).resolve().parent))
import server


def endpoint(value):
    parts = urlsplit(value)
    if (parts.scheme not in ('http', 'https') or not parts.hostname or
            parts.username is not None or parts.port == 0 or
            any(c in value for c in '?#\\') or any(c.isspace() for c in value)):
        raise ValueError()
    return value.rstrip('/')


def configure(name, config):
    try:
        url = endpoint(config[name])
    except ValueError:
        return 'Enter an HTTP or HTTPS URL without credentials, query or fragment.'
    if name == 'prowlarr':
        server.PROWLARR = url
        server.KEY = config['key']
        if not server.KEY:
            if url.lower() not in ('http://localhost:9696', 'http://127.0.0.1:9696'):
                return 'Enter the API key for this URL.'
            server.PROWLARR = 'http://127.0.0.1:9696'
            try:
                xml = subprocess.check_output(
                    ['/usr/bin/podman','exec','prowlarr','cat','/config/config.xml'],
                    timeout=8, stderr=subprocess.DEVNULL)
                server.KEY = ElementTree.fromstring(xml).findtext('ApiKey','').strip()
            except (subprocess.SubprocessError, OSError, ElementTree.ParseError):
                pass
            if not server.KEY:
                return 'Enter an API key or start the local prowlarr container.'
    else:
        server.TRANSMISSION = url
        server.AUTH = {}
        user, password = config['username'], config['password']
        if ':' in user or (password and not user):
            return 'Enter a username without a colon.'
        if user:
            encoded = base64.b64encode(f'{user}:{password}'.encode()).decode()
            server.AUTH = {'Authorization': 'Basic ' + encoded}


def handle(data):
    op, config = data['op'], data['config']
    services = ['prowlarr', 'transmission'] if op == 'connect' else [
        'prowlarr' if op in ('search', 'grab') else 'transmission']
    if op == 'health':
        services = [data['service']]
    errors = []
    for name in services:
        try:
            error = configure(name, config)
            if not error:
                if op not in ('connect', 'health'):
                    return server.api(data)
                server.TIMEOUT = 10 if op == 'connect' else 5
                server.api({'op':'health', 'service':name})
        except HTTPError as exc:
            error = f'HTTP {exc.code}. Check access and URL.'
        except (ValueError, KeyError, TypeError, OSError):
            error = 'Check the URL and service availability.'
        if error:
            errors.append(f'{name.title()}: {error}')
    return {'error': ' '.join(errors)} if errors else True


if __name__ == '__main__':
    print(json.dumps(handle(json.load(sys.stdin))))
