/** Visual tokens mirrored from frontend/src/app/globals.css. */
export const agriTheme = {
  color: {
    primary: '#16a34a',
    primaryHover: '#15803d',
    forest: '#14532d',
    heading: '#19362a',
    text: '#1c1917',
    onPrimary: '#ffffff',
    muted: '#78716c',
    background: '#fafaf9',
    surface: '#ffffff',
    secondary: '#f0fdf4',
    secondaryText: '#14532d',
    highlight: '#fef3c7',
    border: '#e7e5e4',
    inputBorder: '#c8d5c7',
    sellerBorder: '#e5ebe3',
    sellerSurface: '#edf7ee',
    onForest: '#dcfce7',
    destructive: '#dc2626',
    accent: '#fff7ed',
    accentText: '#9a3412',
  },
  control: {
    // Web buttons are 36px high; mobile keeps a 44px touch target.
    minHeight: 44,
    radius: 8,
  },
} as const;
