export type CustomerOption = { name: string; country?: string };

export function filterCustomerSuggestions(options: CustomerOption[], query: string) {
  const prefix = query.trim().toLocaleLowerCase();
  const sorted = [...options].sort((a, b) => a.name.localeCompare(b.name));
  if (!prefix) return sorted;
  const matches = sorted.filter(({ name }) => name.toLocaleLowerCase().startsWith(prefix));
  return prefix.length === 1 ? matches : [
    ...matches,
    ...sorted.filter(({ name }) => {
      const normalized = name.toLocaleLowerCase();
      return normalized.includes(prefix) && !normalized.startsWith(prefix);
    }),
  ];
}
