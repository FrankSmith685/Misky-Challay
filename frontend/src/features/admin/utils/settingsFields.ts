export const focusInvalidSetting = () => {
  requestAnimationFrame(() => {
    document
      .querySelector<HTMLElement>(
        '#business-settings-panel > div:not([hidden]) [aria-invalid="true"]',
      )
      ?.focus();
  });
};

export const isSettingsEmail = (value: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());
