'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { filterCustomerSuggestions, type CustomerOption } from '@/utils/customerSuggestions';

type Props = {
  id?: string;
  value: string;
  options: CustomerOption[];
  inputClassName: string;
  onChange: (value: string) => void;
  onSelect: (option: CustomerOption) => void;
};

export default function CustomerNameInput({ id, value, options, inputClassName, onChange, onSelect }: Props) {
  const [open, setOpen] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const [active, setActive] = useState(-1);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const listId = useId();
  const matches = open ? filterCustomerSuggestions(options, showAll ? '' : value) : [];
  const expanded = matches.length > 0;
  const select = (option: CustomerOption) => {
    onSelect(option);
    setOpen(false);
    setActive(-1);
  };

  useEffect(() => {
    list.current?.children[active]?.scrollIntoView({ block: 'nearest' });
  }, [active]);

  return (
    <div className="relative min-w-0 flex-1" onBlur={(event) => {
      if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
    }}>
      <input
        ref={input}
        id={id}
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={expanded}
        aria-controls={expanded ? listId : undefined}
        aria-activedescendant={expanded && matches[active] ? `${listId}-${active}` : undefined}
        autoComplete="off"
        className={`${inputClassName} ${options.length ? 'pr-9' : ''}`}
        value={value}
        onChange={(event) => {
          onChange(event.target.value);
          setShowAll(false);
          setActive(-1);
          setOpen(true);
        }}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return;
          if (event.key === 'Escape') {
            setOpen(false);
          } else if ((event.key === 'ArrowDown' || event.key === 'ArrowUp') && options.length) {
            event.preventDefault();
            if (!expanded) {
              setShowAll(true);
              setOpen(true);
              setActive(0);
            } else {
              setActive(event.key === 'ArrowDown' ? (active + 1) % matches.length
                : active <= 0 ? matches.length - 1 : active - 1);
            }
          } else if (event.key === 'Enter' && expanded && matches[active]) {
            event.preventDefault();
            select(matches[active]);
          }
        }}
      />
      {options.length > 0 && <button
        type="button"
        aria-label="选择已保存客户"
        title="选择已保存客户"
        aria-expanded={expanded}
        className="absolute inset-y-0 right-0 flex w-9 items-center justify-center text-slate-600 hover:text-slate-900"
        onClick={() => {
          input.current?.focus();
          setShowAll(true);
          setActive(-1);
          setOpen(!expanded || !showAll);
        }}
      ><ChevronDown size={16} aria-hidden="true" /></button>}
      {expanded && <ul ref={list} id={listId} role="listbox" aria-label="已保存客户"
        className="absolute z-20 mt-1 max-h-60 w-full overflow-auto rounded-md border border-slate-200 bg-white py-1 text-sm shadow-lg">
        {matches.map((option, index) => <li key={option.name}
          id={`${listId}-${index}`}
          role="option"
          aria-selected={index === active}
          className={`cursor-pointer break-words px-3 py-2 hover:bg-slate-100 ${index === active ? 'bg-blue-50' : ''}`}
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => select(option)}>
          {option.name}{option.country && <span className="text-slate-500"> · {option.country}</span>}
        </li>)}
      </ul>}
    </div>
  );
}
