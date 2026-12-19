import { SVGProps } from 'react';

type IconProps = SVGProps<SVGSVGElement> & { size?: number };

const base = (size: number) => ({
  width: size,
  height: size,
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.75,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
  'aria-hidden': true,
});

export const IconGrid = ({ size = 18, ...p }: IconProps) => (
  <svg {...base(size)} {...p}><rect x="3" y="3" width="7" height="7" rx="1.5" /><rect x="14" y="3" width="7" height="7" rx="1.5" /><rect x="3" y="14" width="7" height="7" rx="1.5" /><rect x="14" y="14" width="7" height="7" rx="1.5" /></svg>
);
export const IconMatch = ({ size = 18, ...p }: IconProps) => (
  <svg {...base(size)} {...p}><circle cx="6" cy="6" r="2.5" /><circle cx="18" cy="18" r="2.5" /><path d="M8.5 6h5a3 3 0 0 1 3 3v6.5" /><path d="m14 13 2.5 2.5L19 13" /></svg>
);
export const IconAlert = ({ size = 18, ...p }: IconProps) => (
  <svg {...base(size)} {...p}><path d="M10.3 3.9 2.6 17.3A2 2 0 0 0 4.3 20h15.4a2 2 0 0 0 1.7-2.7L13.7 3.9a2 2 0 0 0-3.4 0Z" /><path d="M12 9v4" /><path d="M12 16.5h.01" /></svg>
);
export const IconMap = ({ size = 18, ...p }: IconProps) => (
  <svg {...base(size)} {...p}><path d="M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 1 1 13 0c0 5.4-6.5 11-6.5 11Z" /><circle cx="12" cy="10" r="2.2" /></svg>
);
export const IconHome = ({ size = 18, ...p }: IconProps) => (
  <svg {...base(size)} {...p}><path d="M3 10.5 12 3l9 7.5" /><path d="M5.5 9.5V20h13V9.5" /></svg>
);
export const IconBox = ({ size = 18, ...p }: IconProps) => (
  <svg {...base(size)} {...p}><path d="m12 3 8 4.5v9L12 21l-8-4.5v-9L12 3Z" /><path d="m12 12 8-4.5" /><path d="M12 12v9" /><path d="M12 12 4 7.5" /></svg>
);
export const IconList = ({ size = 18, ...p }: IconProps) => (
  <svg {...base(size)} {...p}><path d="M8 6h12" /><path d="M8 12h12" /><path d="M8 18h12" /><path d="M4 6h.01" /><path d="M4 12h.01" /><path d="M4 18h.01" /></svg>
);
export const IconQr = ({ size = 18, ...p }: IconProps) => (
  <svg {...base(size)} {...p}><rect x="3" y="3" width="6.5" height="6.5" rx="1" /><rect x="14.5" y="3" width="6.5" height="6.5" rx="1" /><rect x="3" y="14.5" width="6.5" height="6.5" rx="1" /><path d="M14.5 14.5h2.5v2.5h-2.5z" /><path d="M19.5 14.5H21v2.5" /><path d="M14.5 20.5H21" /></svg>
);
export const IconTruck = ({ size = 18, ...p }: IconProps) => (
  <svg {...base(size)} {...p}><path d="M3 6h11v10H3z" /><path d="M14 10h4.2l2.8 3v3h-7" /><circle cx="7" cy="18" r="2" /><circle cx="17.5" cy="18" r="2" /></svg>
);
export const IconCheck = ({ size = 18, ...p }: IconProps) => (
  <svg {...base(size)} {...p}><path d="m5 12.5 4.2 4.2L19 7" /></svg>
);
export const IconArrowRight = ({ size = 16, ...p }: IconProps) => (
  <svg {...base(size)} {...p}><path d="M5 12h14" /><path d="m13 6 6 6-6 6" /></svg>
);
export const IconSignOut = ({ size = 17, ...p }: IconProps) => (
  <svg {...base(size)} {...p}><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" /><path d="m16 17 5-5-5-5" /><path d="M21 12H9" /></svg>
);
export const IconMenu = ({ size = 20, ...p }: IconProps) => (
  <svg {...base(size)} {...p}><path d="M4 7h16" /><path d="M4 12h16" /><path d="M4 17h16" /></svg>
);
export const IconClose = ({ size = 18, ...p }: IconProps) => (
  <svg {...base(size)} {...p}><path d="M6 6l12 12" /><path d="M18 6 6 18" /></svg>
);

export function NavIcon({ id }: { id: string }) {
  switch (id) {
    case 'overview': return <IconGrid />;
    case 'recs': return <IconMatch />;
    case 'emergency': return <IconAlert />;
    case 'map': return <IconMap />;
    case 'requests': return <IconHome />;
    case 'inventory': return <IconBox />;
    case 'audit': return <IconList />;
    case 'scan': return <IconQr />;
    case 'tasks':
    case 'deliveries': return <IconTruck />;
    case 'mine': return <IconCheck />;
    default: return <IconGrid />;
  }
}
