import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildColabBridgeSnippet,
  buildColabGeneratePayload,
  buildColabTargetUrl,
  extractColabMediaOutput,
  validateColabEndpointUrl,
} from './colabStudio';

test('validateColabEndpointUrl accepts HTTPS tunnel URLs and localhost while blocking private LAN / metadata SSRF', () => {
  const ngrok = validateColabEndpointUrl('https://demo-studio.ngrok-free.app///');
  assert.equal(ngrok.ok, true);
  if (ngrok.ok) assert.equal(ngrok.normalizedBaseUrl, 'https://demo-studio.ngrok-free.app');

  const local = validateColabEndpointUrl('http://localhost:8000/');
  assert.equal(local.ok, true);

  const cloudMeta = validateColabEndpointUrl('http://169.254.169.254/latest/meta-data');
  assert.equal(cloudMeta.ok, false);

  const privateLan = validateColabEndpointUrl('https://192.168.1.50:8000');
  assert.equal(privateLan.ok, false);

  const insecureRemote = validateColabEndpointUrl('http://example.com');
  assert.equal(insecureRemote.ok, false);
});

test('buildColabGeneratePayload formats FLUX 3 Klein and MiniMax H3 requests with camera motion cues', () => {
  const fluxPayload = buildColabGeneratePayload({
    engine: 'flux3_klein',
    sceneId: 'S01',
    sceneTitle: 'Açılış Karesi',
    prompt: 'Minimalist ceramic mug on warm walnut table, soft morning sun',
    negativePrompt: 'blurry, plastic',
    aspectRatio: '9:16',
    steps: 24,
    guidanceScale: 4,
    seed: 108,
    durationSec: 5,
    fps: 24,
    cameraMotion: 'subtle_dolly_in',
    referenceImageUrl: 'https://cdn.example.com/ref.jpg',
  });
  assert.equal(fluxPayload.model, 'flux-3-klein');
  assert.equal(fluxPayload.steps, 24);
  assert.equal(fluxPayload.reference_image, 'https://cdn.example.com/ref.jpg');

  const minimaxPayload = buildColabGeneratePayload({
    engine: 'minimax_h3',
    sceneId: 'S01',
    sceneTitle: 'Açılış Karesi',
    prompt: 'Steam rising gently from ceramic mug',
    negativePrompt: 'warping',
    aspectRatio: '9:16',
    steps: 20,
    guidanceScale: 3.5,
    seed: null,
    durationSec: 6,
    fps: 24,
    cameraMotion: 'slow_orbit',
    referenceImageUrl: 'data:image/png;base64,AAAA',
  });
  assert.equal(minimaxPayload.model, 'minimax-h3');
  assert.equal(minimaxPayload.duration_sec, 6);
  assert.equal(minimaxPayload.first_frame_image, 'data:image/png;base64,AAAA');
  assert.match(String(minimaxPayload.prompt), /orbital camera arc/i);
});

test('extractColabMediaOutput handles both hosted URLs and raw base64 outputs cleanly', () => {
  const imgOut = extractColabMediaOutput({ image_base64: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJ', seed: 77 }, 'image');
  assert.ok(imgOut);
  assert.match(imgOut.mediaUrl, /^data:image\/png;base64,/);
  assert.equal(imgOut.seed, 77);

  const vidOut = extractColabMediaOutput({ video_url: 'https://demo.trycloudflare.com/out/clip.mp4' }, 'video');
  assert.ok(vidOut);
  assert.equal(vidOut.mediaUrl, 'https://demo.trycloudflare.com/out/clip.mp4');

  assert.equal(buildColabTargetUrl('https://x.ngrok.io/', 'generate/minimax-h3'), 'https://x.ngrok.io/generate/minimax-h3');
  assert.match(buildColabBridgeSnippet(), /\/generate\/flux-klein/);
  assert.match(buildColabBridgeSnippet(), /\/generate\/minimax-h3/);
});
