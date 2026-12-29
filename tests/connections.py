"""Simulate both services in memory, without sockets, Podman or credentials."""
import io
import json
import sys
import unittest
from pathlib import Path
from unittest.mock import patch
from urllib.error import HTTPError

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT/'app'), str(ROOT/'desktop')]
import bridge
import server


class Connections(unittest.TestCase):
    def setUp(self):
        self.config = dict(prowlarr='https://example.test:9443/p/',
                           transmission='https://other.test/t/',
                           key='test-key', username='user', password='pass')
        mock = patch.object(server, 'build_opener')
        mock.start().return_value.open.side_effect = self.respond
        self.addCleanup(mock.stop)

    def respond(self, req, timeout):
        headers = {k.lower(): v for k, v in req.header_items()}
        if req.full_url.startswith('https://example.test:9443/p/api/v1/'):
            self.assertNotIn('authorization', headers)
            self.assertEqual(headers['x-api-key'], 'test-key')
            if req.selector == '/p/api/v1/system/status':
                return io.BytesIO(b'{"version":"1.0"}')
            if req.selector == '/p/api/v1/search?query=test&type=search':
                return io.BytesIO(b'[{"guid":"sample"}]')
            self.assertEqual(req.selector, '/p/api/v1/search')
            self.assertEqual(json.loads(req.data), {'guid':'sample','indexerId':1})
            return io.BytesIO(b'true')
        self.assertEqual(req.full_url, 'https://other.test/t/transmission/rpc')
        self.assertNotIn('x-api-key', headers)
        if headers.get('authorization') != 'Basic dXNlcjpwYXNz':
            raise HTTPError(req.full_url, 401, '', {}, None)
        if 'x-transmission-session-id' not in headers:
            raise HTTPError(req.full_url, 409, '', {'X-Transmission-Session-Id':'session'}, None)
        self.assertEqual(headers['x-transmission-session-id'], 'session')
        method = json.loads(req.data)['method']
        return io.BytesIO(json.dumps({'result':'success','arguments':{'torrents':[{'name':method}]}}).encode())

    def request(self, op, **fields):
        return bridge.handle(dict(op=op, config=self.config, **fields))

    @patch.object(bridge.subprocess, 'check_output', return_value=b'<Config><ApiKey>local</ApiKey></Config>')
    def test_local(self, podman):
        self.config.update(prowlarr='http://localhost:9696', key='')
        self.assertIsNone(bridge.configure('prowlarr', self.config))
        self.assertEqual(server.KEY, 'local')
        self.assertEqual(server.PROWLARR, 'http://127.0.0.1:9696')
        podman.assert_called_once()

    def test_independent_checks(self):
        self.config['password'] = 'wrong'
        self.assertIs(self.request('health', service='prowlarr'), True)
        self.assertIn('Transmission: HTTP 401', self.request('health', service='transmission')['error'])
        self.config.update(key='', password='pass')
        self.assertIs(self.request('health', service='transmission'), True)
        self.assertIn('Prowlarr: Enter', self.request('health', service='prowlarr')['error'])

    def test_custom_services(self):
        self.assertTrue(self.request('connect') is True)
        self.assertEqual(self.request('search', query='test')[0]['guid'], 'sample')
        self.assertIs(self.request('grab', guid='sample', indexerId=1), True)
        self.assertEqual(self.request('queue'), [{'name': 'torrent-get'}])
        for op in ('start', 'stop'):
            self.assertIs(self.request(op, id='a'*40), True)

    @patch.object(bridge.subprocess, 'check_output')
    def test_failures(self, podman):
        self.config.update(key='', password='wrong')
        error = self.request('connect')['error']
        self.assertIn('Prowlarr: Enter the API key', error)
        self.assertIn('Transmission: HTTP 401', error)
        podman.assert_not_called()
        self.config.update(prowlarr='file:///etc', transmission='http://user:pass@localhost')
        self.assertEqual(self.request('connect')['error'].count('Enter an HTTP'), 2)


if __name__ == '__main__':
    unittest.main()
