import { StylesConfig, ClassNamesConfig, Theme } from 'react-select';

/**
 * Get custom styles for react-select that match Radix UI theme
 */
export function getAsyncSelectStyles<OptionType>(hasError?: boolean): StylesConfig<OptionType, false> {
  return {
    control: (provided, state) => ({
      ...provided,
      minHeight: '44px',
      height: '44px',
      borderRadius: '6px',
      borderColor: hasError 
        ? 'hsl(var(--destructive))' 
        : state.isFocused 
        ? 'hsl(var(--ring))' 
        : 'hsl(var(--input))',
      backgroundColor: 'hsl(var(--background))',
      boxShadow: state.isFocused 
        ? '0 0 0 2px hsl(var(--ring) / 0.2)' 
        : 'none',
      '&:hover': {
        borderColor: state.isFocused 
          ? 'hsl(var(--ring))' 
          : hasError 
          ? 'hsl(var(--destructive))' 
          : 'hsl(var(--ring))',
      },
    }),
    menu: (provided) => ({
      ...provided,
      borderRadius: '6px',
      backgroundColor: 'white',
      border: '1px solid hsl(var(--border))',
      boxShadow: '0 4px 6px -1px rgb(0 0 0 / 0.1), 0 2px 4px -2px rgb(0 0 0 / 0.1)',
      // Use --z-popover (1060) to appear above modal content (1050) but below tooltips/notifications
      zIndex: 'var(--z-popover)',
      marginTop: '4px',
    }),
    menuList: (provided) => ({
      ...provided,
      padding: '4px',
    }),
    option: (provided, state) => ({
      ...provided,
      padding: '6px 12px',
      cursor: 'pointer',
      fontSize: '14px',
      borderRadius: '4px',
      backgroundColor: state.isSelected || state.isFocused
        ? 'hsl(var(--accent))'
        : 'transparent',
      color: state.isSelected || state.isFocused
        ? 'hsl(var(--accent-foreground))'
        : 'hsl(var(--foreground))',
      '&:active': {
        backgroundColor: 'hsl(var(--accent))',
      },
    }),
    placeholder: (provided) => ({
      ...provided,
      color: 'hsl(var(--muted-foreground))',
      fontSize: '14px',
    }),
    singleValue: (provided) => ({
      ...provided,
      color: 'hsl(var(--foreground))',
      fontSize: '14px',
    }),
    input: (provided) => ({
      ...provided,
      color: 'hsl(var(--foreground))',
      fontSize: '14px',
    }),
    loadingIndicator: (provided) => ({
      ...provided,
      color: 'hsl(var(--muted-foreground))',
    }),
    noOptionsMessage: (provided) => ({
      ...provided,
      color: 'hsl(var(--muted-foreground))',
      padding: '12px',
      fontSize: '14px',
    }),
    loadingMessage: (provided) => ({
      ...provided,
      color: 'hsl(var(--muted-foreground))',
      padding: '12px',
      fontSize: '14px',
    }),
    indicatorSeparator: (provided) => ({
      ...provided,
      backgroundColor: 'hsl(var(--border))',
    }),
    dropdownIndicator: (provided) => ({
      ...provided,
      color: 'hsl(var(--muted-foreground))',
      '&:hover': {
        color: 'hsl(var(--foreground))',
      },
    }),
    clearIndicator: (provided) => ({
      ...provided,
      color: 'hsl(var(--muted-foreground))',
      '&:hover': {
        color: 'hsl(var(--foreground))',
      },
    }),
  };
}

/**
 * Get class names for react-select components
 */
export function getAsyncSelectClassNames<OptionType>(): ClassNamesConfig<OptionType, false> {
  return {
    control: () => 'transition-colors',
    menu: () => 'animate-in fade-in-0 zoom-in-95',
    option: () => 'transition-colors',
  };
}

/**
 * Get theme customization for react-select
 */
export function getAsyncSelectTheme(theme: Theme): Theme {
  return {
    ...theme,
    borderRadius: 6,
    colors: {
      ...theme.colors,
      primary: 'hsl(var(--ring))',
      primary75: 'hsl(var(--ring) / 0.75)',
      primary50: 'hsl(var(--ring) / 0.5)',
      primary25: 'hsl(var(--ring) / 0.25)',
      danger: 'hsl(var(--destructive))',
      dangerLight: 'hsl(var(--destructive) / 0.1)',
      neutral0: 'hsl(var(--background))',
      neutral5: 'hsl(var(--accent))',
      neutral10: 'hsl(var(--accent))',
      neutral20: 'hsl(var(--border))',
      neutral30: 'hsl(var(--border))',
      neutral40: 'hsl(var(--muted-foreground))',
      neutral50: 'hsl(var(--muted-foreground))',
      neutral60: 'hsl(var(--foreground))',
      neutral70: 'hsl(var(--foreground))',
      neutral80: 'hsl(var(--foreground))',
      neutral90: 'hsl(var(--foreground))',
    },
  };
}
