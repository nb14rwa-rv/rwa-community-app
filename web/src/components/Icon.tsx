import { icons, type IconName, type Shape } from './iconData.ts'
import './icons.css'

type IconProps = { name: IconName; size?: number; className?: string }

function renderShape(shape: Shape, index: number) {
  const attrs = { ...shape.attrs, pathLength: 1 }
  switch (shape.tag) {
    case 'path':
      return <path key={index} {...attrs} />
    case 'circle':
      return <circle key={index} {...attrs} />
    case 'rect':
      return <rect key={index} {...attrs} />
    case 'line':
      return <line key={index} {...attrs} />
    case 'polyline':
      return <polyline key={index} {...attrs} />
  }
}

export function Icon({ name, size = 24, className }: IconProps) {
  return (
    <svg
      className={className ? `icon ${className}` : 'icon'}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {icons[name].map(renderShape)}
    </svg>
  )
}
