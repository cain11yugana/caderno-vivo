export interface MobileAuthEnvironment {
  isMobile: boolean;
  isIos: boolean;
  isInAppWebView: boolean;
  isStandalonePwa: boolean;
  isEmbeddedIframe: boolean;
}

export interface MobileAuthFeedback {
  errorCode: string;
  message: string;
  canTryRedirect: boolean;
  shouldOpenExternalBrowser: boolean;
}

const IN_APP_WEBVIEW_REGEX =
  /\b(FBAN|FBAV|FB_IAB|Instagram|WhatsApp|Line\/|MicroMessenger|BytedanceWebview|TikTok|Snapchat|wv)\b/i;

const MOBILE_UA_REGEX = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini|Mobile/i;

export function detectMobileAuthEnvironment(opts?: {
  userAgent?: string;
  isStandalone?: boolean;
  isEmbeddedIframe?: boolean;
}): MobileAuthEnvironment {
  const ua =
    opts?.userAgent ??
    (typeof navigator !== 'undefined' ? navigator.userAgent : '');

  const isStandalonePwa =
    opts?.isStandalone ??
    (typeof window !== 'undefined' &&
      (window.matchMedia?.('(display-mode: standalone)').matches ||
        Boolean((window.navigator as Navigator & { standalone?: boolean }).standalone)));

  let isEmbeddedIframe = opts?.isEmbeddedIframe ?? false;
  if (opts?.isEmbeddedIframe === undefined && typeof window !== 'undefined') {
    try {
      isEmbeddedIframe = window.self !== window.top;
    } catch {
      isEmbeddedIframe = true;
    }
  }

  return {
    isMobile: MOBILE_UA_REGEX.test(ua),
    isIos: /iPhone|iPad|iPod/i.test(ua),
    isInAppWebView: IN_APP_WEBVIEW_REGEX.test(ua),
    isStandalonePwa,
    isEmbeddedIframe,
  };
}

export function extractAuthErrorCode(error: unknown): string {
  if (error && typeof error === 'object' && 'code' in error) {
    const code = (error as { code?: unknown }).code;
    if (typeof code === 'string' && code.trim()) {
      return code.trim();
    }
  }
  const msg = error instanceof Error ? error.message : String(error ?? '');
  const match = msg.match(/\b(auth\/[a-z0-9-]+)\b/i);
  if (match) return match[1].toLowerCase();
  if (/disallowed_useragent/i.test(msg)) return 'auth/disallowed-useragent';
  return 'auth/unknown';
}

export function shouldAttemptRedirectFallback(
  errorCode: string,
  env: MobileAuthEnvironment
): boolean {
  if (env.isInAppWebView || env.isEmbeddedIframe) {
    return false;
  }

  if (
    errorCode === 'auth/popup-blocked' ||
    errorCode === 'auth/operation-not-supported-in-this-environment'
  ) {
    return true;
  }

  if (
    (env.isMobile || env.isStandalonePwa) &&
    (errorCode === 'auth/cancelled-popup-request' ||
      errorCode === 'auth/internal-error' ||
      (env.isStandalonePwa && errorCode === 'auth/popup-closed-by-user'))
  ) {
    return true;
  }

  return false;
}

export function formatMobileAuthError(
  error: unknown,
  env: MobileAuthEnvironment
): MobileAuthFeedback {
  const errorCode = extractAuthErrorCode(error);

  if (env.isInAppWebView || errorCode === 'auth/disallowed-useragent') {
    return {
      errorCode: 'auth/disallowed-useragent',
      message:
        'O Google não permite login por Gmail dentro do navegador interno de aplicativos (como WhatsApp ou Instagram). Copie o link e abra no Chrome ou Safari do celular.',
      canTryRedirect: false,
      shouldOpenExternalBrowser: true,
    };
  }

  if (errorCode === 'auth/popup-blocked') {
    return {
      errorCode,
      message: env.isEmbeddedIframe
        ? 'O navegador do celular bloqueou a janela do Google. Permita pop-ups ou abra este link diretamente no Chrome/Safari para entrar com seu Gmail.'
        : 'O navegador bloqueou a janela pop-up do Google. Toque em "Entrar sem pop-up" abaixo para concluir o login com seu Gmail.',
      canTryRedirect: !env.isEmbeddedIframe,
      shouldOpenExternalBrowser: env.isEmbeddedIframe,
    };
  }

  if (errorCode === 'auth/popup-closed-by-user') {
    return {
      errorCode,
      message: env.isMobile
        ? 'A janela do Google foi fechada antes de concluir o login. Se o navegador estiver bloqueando pop-ups no celular, use "Entrar sem pop-up".'
        : 'A janela de login com Google foi fechada antes da conclusão.',
      canTryRedirect: !env.isEmbeddedIframe,
      shouldOpenExternalBrowser: env.isEmbeddedIframe,
    };
  }

  if (errorCode === 'auth/cancelled-popup-request') {
    return {
      errorCode,
      message: 'Já existe uma tentativa de login com Google em andamento. Aguarde um instante ou tente sem pop-up.',
      canTryRedirect: !env.isEmbeddedIframe,
      shouldOpenExternalBrowser: false,
    };
  }

  if (errorCode === 'auth/operation-not-supported-in-this-environment') {
    return {
      errorCode,
      message: env.isEmbeddedIframe
        ? 'Este visualizador não suporta login pop-up do Google. Abra o site diretamente no Chrome ou Safari do celular.'
        : 'Este navegador não suporta login por janela pop-up. Toque em "Entrar sem pop-up" para autenticar com seu Gmail.',
      canTryRedirect: !env.isEmbeddedIframe,
      shouldOpenExternalBrowser: env.isEmbeddedIframe,
    };
  }

  if (errorCode === 'auth/unauthorized-domain') {
    return {
      errorCode,
      message:
        'Este endereço ainda não está autorizado no Firebase Authentication (Domínios autorizados). Adicione este domínio nas configurações do Firebase.',
      canTryRedirect: false,
      shouldOpenExternalBrowser: false,
    };
  }

  if (errorCode === 'auth/network-request-failed') {
    return {
      errorCode,
      message:
        'Sem conexão estável para falar com o Google agora. Verifique o Wi-Fi ou 4G/5G e tente novamente.',
      canTryRedirect: false,
      shouldOpenExternalBrowser: false,
    };
  }

  const rawMsg = error instanceof Error ? error.message.trim() : '';
  return {
    errorCode,
    message:
      rawMsg && !rawMsg.startsWith('Firebase:')
        ? rawMsg
        : 'Não foi possível concluir o login com Gmail agora. Tente novamente ou use o login sem pop-up.',
    canTryRedirect: !env.isEmbeddedIframe,
    shouldOpenExternalBrowser: env.isEmbeddedIframe,
  };
}
