export function quoteFreightLabel(quotationType: string | undefined, customLabel: string | undefined, defaultLabel: string) {
  return (quotationType === 'FOB' && customLabel?.trim()) || defaultLabel;
}
