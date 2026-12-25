import type { SVGProps } from 'react'

// Icons the Video.js neutral set does not have, drawn to match it: 18px grid,
// filled, 1.5px strokes with round ends.

function Icon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width={18}
      height={18}
      fill="currentColor"
      aria-hidden="true"
      viewBox="0 0 18 18"
      {...props}
    />
  )
}

export function NextIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <Icon {...props}>
      <path d="m11.473 10.476-6.845 4.256a1.697 1.697 0 0 1-2.364-.547 1.77 1.77 0 0 1-.264-.93v-8.51C2 3.78 2.768 3 3.714 3c.324 0 .64.093.914.268l6.845 4.255a1.763 1.763 0 0 1 0 2.953" />
      <rect width={1.75} height={12} x={13.75} y={3} rx={0.875} />
    </Icon>
  )
}

export function TheaterEnterIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <Icon {...props}>
      <rect width={14.5} height={8.5} x={1.75} y={4.75} fill="none" stroke="currentColor" strokeWidth={1.5} rx={2.25} />
    </Icon>
  )
}

export function TheaterExitIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <Icon {...props}>
      <rect width={16} height={10} x={1} y={4} rx={3} />
    </Icon>
  )
}
