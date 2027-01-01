import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseRange } from '../server/utils/audio';
import { sniffImage, sniffVideo } from '../server/utils/images';
import { isPrivateAddress, publicUrl } from '../server/utils/linkPreview';

// What the server accepts as an upload, and which web addresses it will fetch for link previews.
const bytes = (...values: number[]) => Uint8Array.from(values);
const ascii = (text: string) => [...text].map(char => char.charCodeAt(0));

test('pictures are recognised by their contents, not their name', () => {
  assert.equal(sniffImage(bytes(0xff, 0xd8, 0xff, 0xe0)), 'image/jpeg');
  assert.equal(sniffImage(bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)), 'image/png');
  assert.equal(sniffImage(bytes(...ascii('GIF89a'))), 'image/gif');
  assert.equal(sniffImage(bytes(...ascii('RIFF'), 0, 0, 0, 0, ...ascii('WEBP'))), 'image/webp');
});

test('things that are not pictures are refused (a web page, a script, an SVG, nothing)', () => {
  for (const text of ['<html><script>alert(1)</script>', '<svg xmlns="http://www.w3.org/2000/svg">', '#!/bin/sh\nrm -rf /', 'MZ\u0090\u0000']) {
    assert.equal(sniffImage(bytes(...ascii(text))), null, text);
  }
  assert.equal(sniffImage(bytes()), null);
});

test('videos are recognised: MP4, MOV and WebM', () => {
  assert.equal(sniffVideo(bytes(0, 0, 0, 0x18, ...ascii('ftypmp42'), 0, 0, 0, 0)), 'video/mp4');
  assert.equal(sniffVideo(bytes(0, 0, 0, 0x14, ...ascii('ftypqt  '), 0, 0, 0, 0)), 'video/quicktime');
  assert.equal(sniffVideo(bytes(0x1a, 0x45, 0xdf, 0xa3, 0x9f)), 'video/webm');
});

test('a picture or text is not mistaken for a video', () => {
  assert.equal(sniffVideo(bytes(0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0, 0)), null);
  assert.equal(sniffVideo(bytes(...ascii('hello world, this is just text'))), null);
  assert.equal(sniffVideo(bytes()), null);
});

test('byte ranges (for skipping ahead in a video)', () => {
  assert.deepEqual(parseRange('bytes=0-9', 100), { start: 0, end: 9 });
  assert.deepEqual(parseRange('bytes=90-', 100), { start: 90, end: 99 });
  assert.deepEqual(parseRange('bytes=-10', 100), { start: 90, end: 99 });
  assert.deepEqual(parseRange('bytes=50-5000', 100), { start: 50, end: 99 });
  assert.equal(parseRange('bytes=100-200', 100), 'unsatisfiable');
  assert.equal(parseRange('bytes=9-2', 100), 'unsatisfiable');
  assert.equal(parseRange(null, 100), null);
  assert.equal(parseRange('items=0-5', 100), null);
});

test('link previews never fetch private or internal addresses', () => {
  for (const ip of ['127.0.0.1', '10.0.0.5', '192.168.1.1', '172.16.0.1', '172.31.255.255', '169.254.169.254', '100.64.0.1', '0.0.0.0', '224.0.0.1', '::1', 'fd00::1', 'fe80::1', '::ffff:127.0.0.1', '::ffff:10.1.2.3',
    // The same addresses as a URL spells them, and other ways to write an IPv4 address inside an IPv6 one.
    '::ffff:7f00:1', '::ffff:a9fe:a9fe', '::7f00:1', '::ffff:0:7f00:1', '64:ff9b::7f00:1', '2002:7f00:1::', '2001:0:7f00:1::', 'fe80::1%eth0', 'ff02::1', 'not an address']) {
    assert.equal(isPrivateAddress(ip), true, ip);
  }
  for (const ip of ['8.8.8.8', '1.1.1.1', '172.15.0.1', '172.32.0.1', '93.184.216.34', '2606:4700:4700::1111', '2a00:1450:4009:81f::200e', '2001:4860:4860::8888']) assert.equal(isPrivateAddress(ip), false, ip);
});

test('link previews only accept ordinary public web addresses', () => {
  assert.equal(publicUrl('https://example.com/a?b=1#frag')?.toString(), 'https://example.com/a?b=1');
  assert.ok(publicUrl('http://example.com'));
  for (const bad of ['file:///etc/passwd', 'ftp://example.com', 'javascript:alert(1)', 'https://user:pass@example.com', 'https://example.com:8443/', 'https://localhost/', 'https://intranet/', 'https://printer.local/', 'https://thing.internal/',
    'http://127.0.0.1/', 'http://169.254.169.254/latest/meta-data/', 'http://[::1]/', 'http://10.0.0.1/', 'not a url',
    'http://[::ffff:127.0.0.1]/', 'http://[::ffff:169.254.169.254]/latest/meta-data/', 'http://[::127.0.0.1]/', 'http://2130706433/', 'http://0x7f.1/', 'http://localhost./', 'http://metadata.google.internal./', '']) {
    assert.equal(publicUrl(bad), null, bad);
  }
});
