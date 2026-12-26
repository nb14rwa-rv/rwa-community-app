// Icon shapes copied from Lucide (https://lucide.dev, ISC licence, see ICONS-LICENSE.txt).
// Drawn on a 24px grid; the Icon component renders them at 1.5px stroke.

export const iconNames = [
  'house',
  'user-round',
  'book-user',
  'layout-dashboard',
  'shield-check',
  'indian-rupee',
  'qr-code',
  'search',
  'search-x',
  'x',
  'log-out',
  'log-in',
  'arrow-left',
  'chevron-right',
  'map-pin',
  'user',
  'star',
  'users',
  'phone',
  'calendar',
  'circle-check',
  'clock',
  'receipt',
  'external-link',
  'copy',
  'check',
  'badge-check',
  'key-round',
  'list-checks',
  'message-circle',
  'heart',
  'send',
  'bookmark',
  'chart-column',
  'pin',
  'inbox',
  'wifi-off',
  'triangle-alert',
  'refresh-cw',
  'lock',
  'briefcase',
  'sliders-horizontal',
  'circle',
] as const

export type IconName = typeof iconNames[number]

export type Shape = {
  tag: 'path' | 'circle' | 'rect' | 'line' | 'polyline'
  attrs: Record<string, string | number>
}

export const icons: Record<IconName, Shape[]> = {
  'house': [
    { tag: 'path', attrs: {d: 'M15 21v-8a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v8'} },
    { tag: 'path', attrs: {d: 'M3 10a2 2 0 0 1 .709-1.528l7-6a2 2 0 0 1 2.582 0l7 6A2 2 0 0 1 21 10v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z'} },
  ],
  'user-round': [
    { tag: 'circle', attrs: {cx: 12,cy: 8,r: 5} },
    { tag: 'path', attrs: {d: 'M20 21a8 8 0 0 0-16 0'} },
  ],
  'book-user': [
    { tag: 'path', attrs: {d: 'M15 13a3 3 0 1 0-6 0'} },
    { tag: 'path', attrs: {d: 'M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H19a1 1 0 0 1 1 1v18a1 1 0 0 1-1 1H6.5a1 1 0 0 1 0-5H20'} },
    { tag: 'circle', attrs: {cx: 12,cy: 8,r: 2} },
  ],
  'layout-dashboard': [
    { tag: 'rect', attrs: {width: 7,height: 9,x: 3,y: 3,rx: 1} },
    { tag: 'rect', attrs: {width: 7,height: 5,x: 14,y: 3,rx: 1} },
    { tag: 'rect', attrs: {width: 7,height: 9,x: 14,y: 12,rx: 1} },
    { tag: 'rect', attrs: {width: 7,height: 5,x: 3,y: 16,rx: 1} },
  ],
  'shield-check': [
    { tag: 'path', attrs: {d: 'M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z'} },
    { tag: 'path', attrs: {d: 'm9 12 2 2 4-4'} },
  ],
  'indian-rupee': [
    { tag: 'path', attrs: {d: 'm14 20-8-8h4c5.333 0 5.333-8 0-8'} },
    { tag: 'path', attrs: {d: 'M6 4h12'} },
    { tag: 'path', attrs: {d: 'M6 8h12'} },
  ],
  'qr-code': [
    { tag: 'rect', attrs: {width: 5,height: 5,x: 3,y: 3,rx: 1} },
    { tag: 'rect', attrs: {width: 5,height: 5,x: 16,y: 3,rx: 1} },
    { tag: 'rect', attrs: {width: 5,height: 5,x: 3,y: 16,rx: 1} },
    { tag: 'path', attrs: {d: 'M21 16h-3a2 2 0 0 0-2 2v3'} },
    { tag: 'path', attrs: {d: 'M21 21v.01'} },
    { tag: 'path', attrs: {d: 'M12 7v3a2 2 0 0 1-2 2H7'} },
    { tag: 'path', attrs: {d: 'M3 12h.01'} },
    { tag: 'path', attrs: {d: 'M12 3h.01'} },
    { tag: 'path', attrs: {d: 'M12 16v.01'} },
    { tag: 'path', attrs: {d: 'M16 12h1'} },
    { tag: 'path', attrs: {d: 'M21 12v.01'} },
    { tag: 'path', attrs: {d: 'M12 21v-1'} },
  ],
  'search': [
    { tag: 'path', attrs: {d: 'm21 21-4.34-4.34'} },
    { tag: 'circle', attrs: {cx: 11,cy: 11,r: 8} },
  ],
  'search-x': [
    { tag: 'path', attrs: {d: 'm13.5 8.5-5 5'} },
    { tag: 'path', attrs: {d: 'm8.5 8.5 5 5'} },
    { tag: 'circle', attrs: {cx: 11,cy: 11,r: 8} },
    { tag: 'path', attrs: {d: 'm21 21-4.3-4.3'} },
  ],
  'x': [
    { tag: 'path', attrs: {d: 'M18 6 6 18'} },
    { tag: 'path', attrs: {d: 'm6 6 12 12'} },
  ],
  'log-out': [
    { tag: 'path', attrs: {d: 'm16 17 5-5-5-5'} },
    { tag: 'path', attrs: {d: 'M21 12H9'} },
    { tag: 'path', attrs: {d: 'M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4'} },
  ],
  'log-in': [
    { tag: 'path', attrs: {d: 'm10 17 5-5-5-5'} },
    { tag: 'path', attrs: {d: 'M15 12H3'} },
    { tag: 'path', attrs: {d: 'M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4'} },
  ],
  'arrow-left': [
    { tag: 'path', attrs: {d: 'm12 19-7-7 7-7'} },
    { tag: 'path', attrs: {d: 'M19 12H5'} },
  ],
  'chevron-right': [
    { tag: 'path', attrs: {d: 'm9 18 6-6-6-6'} },
  ],
  'map-pin': [
    { tag: 'path', attrs: {d: 'M20 10c0 4.993-5.539 10.193-7.399 11.799a1 1 0 0 1-1.202 0C9.539 20.193 4 14.993 4 10a8 8 0 0 1 16 0'} },
    { tag: 'circle', attrs: {cx: 12,cy: 10,r: 3} },
  ],
  'briefcase': [
    { tag: 'path', attrs: {d: 'M16 20V4a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16'} },
    { tag: 'rect', attrs: {width: 20,height: 14,x: 2,y: 6,rx: 2} },
  ],
  'user': [
    { tag: 'path', attrs: {d: 'M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2'} },
    { tag: 'circle', attrs: {cx: 12,cy: 7,r: 4} },
  ],
  'star': [
    { tag: 'path', attrs: {d: 'M11.525 2.295a.53.53 0 0 1 .95 0l2.31 4.679a2.12 2.12 0 0 0 1.595 1.16l5.166.756a.53.53 0 0 1 .294.904l-3.736 3.638a2.12 2.12 0 0 0-.611 1.878l.882 5.14a.53.53 0 0 1-.771.56l-4.618-2.428a2.12 2.12 0 0 0-1.973 0L6.396 21.01a.53.53 0 0 1-.77-.56l.881-5.139a2.12 2.12 0 0 0-.611-1.879L2.16 9.795a.53.53 0 0 1 .294-.906l5.165-.755a2.12 2.12 0 0 0 1.597-1.16z'} },
  ],
  'users': [
    { tag: 'path', attrs: {d: 'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2'} },
    { tag: 'path', attrs: {d: 'M16 3.128a4 4 0 0 1 0 7.744'} },
    { tag: 'path', attrs: {d: 'M22 21v-2a4 4 0 0 0-3-3.87'} },
    { tag: 'circle', attrs: {cx: 9,cy: 7,r: 4} },
  ],
  'phone': [
    { tag: 'path', attrs: {d: 'M13.832 16.568a1 1 0 0 0 1.213-.303l.355-.465A2 2 0 0 1 17 15h3a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2A18 18 0 0 1 2 4a2 2 0 0 1 2-2h3a2 2 0 0 1 2 2v3a2 2 0 0 1-.8 1.6l-.468.351a1 1 0 0 0-.292 1.233 14 14 0 0 0 6.392 6.384'} },
  ],
  'calendar': [
    { tag: 'path', attrs: {d: 'M8 2v3'} },
    { tag: 'path', attrs: {d: 'M16 2v3'} },
    { tag: 'rect', attrs: {x: 3,y: 3,width: 18,height: 18,rx: 2} },
    { tag: 'path', attrs: {d: 'M3 9h18'} },
  ],
  'circle-check': [
    { tag: 'circle', attrs: {cx: 12,cy: 12,r: 10} },
    { tag: 'path', attrs: {d: 'm16 9-5.5 5.5L8 12'} },
  ],
  'clock': [
    { tag: 'circle', attrs: {cx: 12,cy: 12,r: 10} },
    { tag: 'path', attrs: {d: 'M12 6v6l4 2'} },
  ],
  'receipt': [
    { tag: 'path', attrs: {d: 'M12 17V7'} },
    { tag: 'path', attrs: {d: 'M16 8h-6a2 2 0 0 0 0 4h4a2 2 0 0 1 0 4H8'} },
    { tag: 'path', attrs: {d: 'M4 3a1 1 0 0 1 1-1 1.3 1.3 0 0 1 .7.2l.933.6a1.3 1.3 0 0 0 1.4 0l.934-.6a1.3 1.3 0 0 1 1.4 0l.933.6a1.3 1.3 0 0 0 1.4 0l.933-.6a1.3 1.3 0 0 1 1.4 0l.934.6a1.3 1.3 0 0 0 1.4 0l.933-.6A1.3 1.3 0 0 1 19 2a1 1 0 0 1 1 1v18a1 1 0 0 1-1 1 1.3 1.3 0 0 1-.7-.2l-.933-.6a1.3 1.3 0 0 0-1.4 0l-.934.6a1.3 1.3 0 0 1-1.4 0l-.933-.6a1.3 1.3 0 0 0-1.4 0l-.933.6a1.3 1.3 0 0 1-1.4 0l-.934-.6a1.3 1.3 0 0 0-1.4 0l-.933.6a1.3 1.3 0 0 1-.7.2 1 1 0 0 1-1-1z'} },
  ],
  'external-link': [
    { tag: 'path', attrs: {d: 'M15 3h6v6'} },
    { tag: 'path', attrs: {d: 'M10 14 21 3'} },
    { tag: 'path', attrs: {d: 'M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6'} },
  ],
  'copy': [
    { tag: 'rect', attrs: {width: 14,height: 14,x: 8,y: 8,rx: 2,ry: 2} },
    { tag: 'path', attrs: {d: 'M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2'} },
  ],
  'check': [
    { tag: 'path', attrs: {d: 'M20 6 9 17l-5-5'} },
  ],
  'badge-check': [
    { tag: 'path', attrs: {d: 'M3.85 8.62a4 4 0 0 1 4.78-4.77 4 4 0 0 1 6.74 0 4 4 0 0 1 4.78 4.78 4 4 0 0 1 0 6.74 4 4 0 0 1-4.77 4.78 4 4 0 0 1-6.75 0 4 4 0 0 1-4.78-4.77 4 4 0 0 1 0-6.76'} },
    { tag: 'path', attrs: {d: 'm16 9-5.5 5.5L8 12'} },
  ],
  'key-round': [
    { tag: 'path', attrs: {d: 'M2.586 17.414A2 2 0 0 0 2 18.828V21a1 1 0 0 0 1 1h3a1 1 0 0 0 1-1v-1a1 1 0 0 1 1-1h1a1 1 0 0 0 1-1v-1a1 1 0 0 1 1-1h.172a2 2 0 0 0 1.414-.586l.814-.814a6.5 6.5 0 1 0-4-4z'} },
    { tag: 'circle', attrs: {cx: 16.5,cy: 7.5,r: '.5'} },
  ],
  'list-checks': [
    { tag: 'path', attrs: {d: 'M13 5h8'} },
    { tag: 'path', attrs: {d: 'M13 12h8'} },
    { tag: 'path', attrs: {d: 'M13 19h8'} },
    { tag: 'path', attrs: {d: 'm3 17 2 2 4-4'} },
    { tag: 'path', attrs: {d: 'm3 7 2 2 4-4'} },
  ],
  'heart': [
    { tag: 'path', attrs: {d: 'M2 9.5a5.5 5.5 0 0 1 9.591-3.676.56.56 0 0 0 .818 0A5.49 5.49 0 0 1 22 9.5c0 2.29-1.5 4-3 5.5l-5.492 5.313a2 2 0 0 1-3 .019L5 15c-1.5-1.5-3-3.2-3-5.5'} },
  ],
  'send': [
    { tag: 'path', attrs: {d: 'M14.536 21.686a.5.5 0 0 0 .937-.024l6.5-19a.496.496 0 0 0-.635-.635l-19 6.5a.5.5 0 0 0-.024.937l7.93 3.18a2 2 0 0 1 1.112 1.11z'} },
    { tag: 'path', attrs: {d: 'm21.854 2.147-10.94 10.939'} },
  ],
  'bookmark': [
    { tag: 'path', attrs: {d: 'm19 21-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z'} },
  ],
  'message-circle': [
    { tag: 'path', attrs: {d: 'M2.992 16.342a2 2 0 0 1 .094 1.167l-1.065 3.29a1 1 0 0 0 1.236 1.168l3.413-.998a2 2 0 0 1 1.099.092 10 10 0 1 0-4.777-4.719'} },
  ],
  'chart-column': [
    { tag: 'path', attrs: {d: 'M3 3v16a2 2 0 0 0 2 2h16'} },
    { tag: 'path', attrs: {d: 'M18 17V9'} },
    { tag: 'path', attrs: {d: 'M13 17V5'} },
    { tag: 'path', attrs: {d: 'M8 17v-3'} },
  ],
  'pin': [
    { tag: 'path', attrs: {d: 'M12 17v5'} },
    { tag: 'path', attrs: {d: 'M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z'} },
  ],
  'inbox': [
    { tag: 'polyline', attrs: {points: '22 12 16 12 14 15 10 15 8 12 2 12'} },
    { tag: 'path', attrs: {d: 'M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11'} },
  ],
  'wifi-off': [
    { tag: 'path', attrs: {d: 'M12 20h.01'} },
    { tag: 'path', attrs: {d: 'M8.5 16.429a5 5 0 0 1 7 0'} },
    { tag: 'path', attrs: {d: 'M5 12.859a10 10 0 0 1 5.17-2.69'} },
    { tag: 'path', attrs: {d: 'M19 12.859a10 10 0 0 0-2.007-1.523'} },
    { tag: 'path', attrs: {d: 'M2 8.82a15 15 0 0 1 4.177-2.643'} },
    { tag: 'path', attrs: {d: 'M22 8.82a15 15 0 0 0-11.288-3.764'} },
    { tag: 'path', attrs: {d: 'm2 2 20 20'} },
  ],
  'triangle-alert': [
    { tag: 'path', attrs: {d: 'm21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3'} },
    { tag: 'path', attrs: {d: 'M12 9v4'} },
    { tag: 'path', attrs: {d: 'M12 17h.01'} },
  ],
  'refresh-cw': [
    { tag: 'path', attrs: {d: 'M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8'} },
    { tag: 'path', attrs: {d: 'M21 3v5h-5'} },
    { tag: 'path', attrs: {d: 'M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16'} },
    { tag: 'path', attrs: {d: 'M8 16H3v5'} },
  ],
  'lock': [
    { tag: 'rect', attrs: {width: 18,height: 11,x: 3,y: 11,rx: 2,ry: 2} },
    { tag: 'path', attrs: {d: 'M7 11V7a5 5 0 0 1 10 0v4'} },
  ],
  'sliders-horizontal': [
    { tag: 'line', attrs: {x1: 21,x2: 14,y1: 4,y2: 4} },
    { tag: 'line', attrs: {x1: 10,x2: 3,y1: 4,y2: 4} },
    { tag: 'line', attrs: {x1: 21,x2: 12,y1: 12,y2: 12} },
    { tag: 'line', attrs: {x1: 8,x2: 3,y1: 12,y2: 12} },
    { tag: 'line', attrs: {x1: 21,x2: 16,y1: 20,y2: 20} },
    { tag: 'line', attrs: {x1: 12,x2: 3,y1: 20,y2: 20} },
    { tag: 'line', attrs: {x1: 14,x2: 14,y1: 2,y2: 6} },
    { tag: 'line', attrs: {x1: 8,x2: 8,y1: 10,y2: 14} },
    { tag: 'line', attrs: {x1: 16,x2: 16,y1: 18,y2: 22} },
  ],
  'circle': [
    { tag: 'circle', attrs: {cx: 12,cy: 12,r: 10} },
  ],
}
