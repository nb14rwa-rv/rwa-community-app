// Install help: what to tell someone about adding the app to their home screen, by device and browser.
// Pure functions only; the hook that reads the real browser lives in useInstall.ts.

export type OS = 'ios' | 'android' | 'mac' | 'windows' | 'linux' | 'other'
export type Browser = 'safari' | 'chrome' | 'edge' | 'firefox' | 'samsung' | 'opera' | 'other'
export type Platform = { os: OS; browser: Browser; inApp: string | null }

export type Env = {
  ua: string
  platform?: string
  maxTouchPoints?: number
  /** Running as the installed app right now. */
  standalone: boolean
  /** The browser offered a one-tap install (beforeinstallprompt). */
  canPrompt: boolean
  /** This browser has seen the app run installed before (not knowable on iPhone, whose home-screen app is separate). */
  installedBefore: boolean
}

export type Advice = {
  kind: 'installed' | 'prompt' | 'already' | 'open-in-browser' | 'steps' | 'unsupported'
  title: string
  steps: string[]
  note?: string
}

// Apps that open links in their own embedded browser, where installing is not offered.
const IN_APP: [RegExp, string][] = [
  [/FBAN|FBAV|FB_IAB/i, 'Facebook'],
  [/Instagram/i, 'Instagram'],
  [/Line\//i, 'Line'],
  [/Twitter/i, 'X'],
  [/Snapchat/i, 'Snapchat'],
  [/Telegram/i, 'Telegram'],
  [/WhatsApp/i, 'WhatsApp'],
  [/; wv\)/, 'an app'], // Android WebView
]

export function detectPlatform(ua: string, platform = '', maxTouchPoints = 0): Platform {
  // iPadOS 13+ Safari reports itself as a Mac; touch support gives it away.
  const iPadAsMac = /Macintosh/.test(ua) && maxTouchPoints > 1
  let os: OS = 'other'
  if (/iPhone|iPad|iPod/.test(ua) || iPadAsMac) os = 'ios'
  else if (/Android/.test(ua)) os = 'android'
  else if (/Windows/.test(ua) || /Win/.test(platform)) os = 'windows'
  else if (/Macintosh|Mac OS X/.test(ua)) os = 'mac'
  else if (/Linux|X11|CrOS/.test(ua)) os = 'linux'

  let browser: Browser = 'other'
  if (/SamsungBrowser/i.test(ua)) browser = 'samsung'
  else if (/EdgA|EdgiOS|Edg\//.test(ua)) browser = 'edge'
  else if (/OPR\/|OPT\/|Opera/i.test(ua)) browser = 'opera'
  else if (/FxiOS|Firefox/i.test(ua)) browser = 'firefox'
  else if (/CriOS|Chrome\//.test(ua)) browser = 'chrome'
  else if (/Safari\//.test(ua) || (os === 'ios' && /AppleWebKit/.test(ua))) browser = 'safari'

  const hit = IN_APP.find(([re]) => re.test(ua))
  return { os, browser, inApp: hit ? hit[1] : null }
}

const IOS_WARNING =
  'On iPhone, the home-screen app does not share your sign-in with Safari. If you signed in with "Just this phone", ' +
  'sign in with Google instead, or you will be signed out inside the app.'

export function installAdvice(env: Env): Advice {
  const p = detectPlatform(env.ua, env.platform, env.maxTouchPoints)

  if (env.standalone) {
    return {
      kind: 'installed',
      title: 'You are using the installed app',
      steps: [],
      note: 'Nothing more to do. It updates itself whenever you open it with a connection.',
    }
  }

  if (p.inApp) {
    return p.os === 'ios'
      ? {
          kind: 'open-in-browser',
          title: `Open this page in Safari first`,
          steps: [
            `You are inside ${p.inApp}, which cannot add apps to your home screen.`,
            'Tap the compass or share icon (usually at the bottom or top right) and choose Open in Safari.',
            'Then follow the Add to Home Screen steps there.',
          ],
        }
      : {
          kind: 'open-in-browser',
          title: 'Open this page in Chrome first',
          steps: [
            `You are inside ${p.inApp}, which cannot add apps to your home screen.`,
            'Tap the menu (three dots, top right) and choose Open in Chrome or Open in browser.',
            'Then follow the install steps there.',
          ],
        }
  }

  const steps = platformSteps(p)

  if (env.installedBefore && p.os !== 'ios') {
    return {
      kind: 'already',
      title: 'It looks like the app is already on this device',
      steps: ['Look for "RWA" on your home screen or in your app list and open it from there.', ...steps.length ? ['Cannot find it? Add it again:', ...steps] : []],
    }
  }

  if (env.canPrompt) {
    return { kind: 'prompt', title: 'Install the app', steps, note: p.os === 'ios' ? IOS_WARNING : undefined }
  }

  if (steps.length === 0) {
    return {
      kind: 'unsupported',
      title: 'This browser cannot install the app',
      steps: ['Open this page in Chrome or Edge to install it, or bookmark it.'],
    }
  }

  return {
    kind: 'steps',
    title: p.os === 'ios' ? 'Add to your home screen' : 'Install the app',
    steps,
    note: p.os === 'ios' ? IOS_WARNING : undefined,
  }
}

function platformSteps(p: Platform): string[] {
  if (p.os === 'ios') {
    if (p.browser === 'safari') {
      return [
        'Tap the Share button (a square with an arrow pointing up) at the bottom of Safari. On iPad it is at the top.',
        'Scroll down and tap Add to Home Screen.',
        'Tap Add. The RWA icon now appears on your home screen.',
      ]
    }
    return [
      'Tap the Share icon in the address bar.',
      'Choose Add to Home Screen, then tap Add.',
      'If you do not see Add to Home Screen, open this page in Safari and use its Share button.',
    ]
  }
  if (p.os === 'android') {
    if (p.browser === 'samsung') {
      return ['Tap the menu (three lines) at the bottom right.', 'Tap Add page to, then Home screen.', 'Tap Add.']
    }
    if (p.browser === 'firefox') {
      return ['Tap the menu (three dots).', 'Tap Install.', 'Tap Add to home screen.']
    }
    return [
      'Tap the menu (three dots) at the top right.',
      'Tap Install app, or Add to Home screen.',
      'Tap Install. The RWA icon now appears on your home screen.',
    ]
  }
  if (p.os === 'mac' && p.browser === 'safari') {
    return ['Open the File menu.', 'Choose Add to Dock.', 'Click Add.']
  }
  if (p.browser === 'chrome' || p.browser === 'edge') {
    return [
      'Look for the install icon at the right end of the address bar and click it.',
      'No icon? Open the menu (three dots), then choose Install NB 14th Block RWA (or Save and share, then Install page as app).',
      'Click Install.',
    ]
  }
  return []
}
