import test from 'node:test';
import assert from 'node:assert/strict';
import {
  detectMobileAuthEnvironment,
  extractAuthErrorCode,
  formatMobileAuthError,
  shouldAttemptRedirectFallback,
} from './mobileAuth';

test('detectMobileAuthEnvironment identifies Instagram/WhatsApp WebViews vs standard mobile browsers', () => {
  const igEnv = detectMobileAuthEnvironment({
    userAgent:
      'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 320.0',
    isStandalone: false,
    isEmbeddedIframe: false,
  });
  assert.equal(igEnv.isMobile, true);
  assert.equal(igEnv.isIos, true);
  assert.equal(igEnv.isInAppWebView, true);

  const chromeAndroid = detectMobileAuthEnvironment({
    userAgent:
      'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36',
    isStandalone: false,
    isEmbeddedIframe: false,
  });
  assert.equal(chromeAndroid.isMobile, true);
  assert.equal(chromeAndroid.isIos, false);
  assert.equal(chromeAndroid.isInAppWebView, false);
});

test('shouldAttemptRedirectFallback enables redirect on top-level mobile popup blockers and avoids loops inside iframes/webviews', () => {
  const topMobile = detectMobileAuthEnvironment({
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) Mobile/15E148 Safari/604.1',
    isStandalone: true,
    isEmbeddedIframe: false,
  });
  assert.equal(shouldAttemptRedirectFallback('auth/popup-blocked', topMobile), true);
  assert.equal(shouldAttemptRedirectFallback('auth/popup-closed-by-user', topMobile), true);
  assert.equal(shouldAttemptRedirectFallback('auth/network-request-failed', topMobile), false);

  const iframeMobile = detectMobileAuthEnvironment({
    userAgent: 'Mozilla/5.0 (Linux; Android 14) Chrome/126.0 Mobile Safari/537.36',
    isStandalone: false,
    isEmbeddedIframe: true,
  });
  assert.equal(shouldAttemptRedirectFallback('auth/popup-blocked', iframeMobile), false);

  const webviewMobile = detectMobileAuthEnvironment({
    userAgent: 'Mozilla/5.0 (Linux; Android 14; wv) AppleWebKit/537.36 Version/4.0 Chrome/126.0 Mobile Safari/537.36',
    isStandalone: false,
    isEmbeddedIframe: false,
  });
  assert.equal(shouldAttemptRedirectFallback('auth/popup-blocked', webviewMobile), false);
});

test('extractAuthErrorCode parses Firebase Error objects and raw error strings', () => {
  assert.equal(extractAuthErrorCode({ code: 'auth/popup-blocked' }), 'auth/popup-blocked');
  assert.equal(
    extractAuthErrorCode(new Error('Firebase: Error (auth/unauthorized-domain).')),
    'auth/unauthorized-domain'
  );
});

test('formatMobileAuthError yields Portuguese guidance and actionable flags', () => {
  const topMobile = detectMobileAuthEnvironment({
    userAgent: 'Mozilla/5.0 (Linux; Android 14) Chrome/126.0 Mobile Safari/537.36',
    isStandalone: false,
    isEmbeddedIframe: false,
  });

  const popupBlocked = formatMobileAuthError({ code: 'auth/popup-blocked' }, topMobile);
  assert.equal(popupBlocked.canTryRedirect, true);
  assert.equal(popupBlocked.shouldOpenExternalBrowser, false);
  assert.match(popupBlocked.message, /Gmail|pop-up/i);

  const webview = detectMobileAuthEnvironment({
    userAgent: 'Mozilla/5.0 (iPhone) WhatsApp/2.24.10',
    isStandalone: false,
    isEmbeddedIframe: false,
  });
  const webviewErr = formatMobileAuthError({ code: 'auth/popup-blocked' }, webview);
  assert.equal(webviewErr.canTryRedirect, false);
  assert.equal(webviewErr.shouldOpenExternalBrowser, true);
  assert.match(webviewErr.message, /Chrome ou Safari/i);
});
