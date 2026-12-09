import Icon from './Icon';

interface Props {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  label?: string; // read by screen readers
}

export default function SearchInput({ value, onChange, placeholder = 'Search', label = 'Search' }: Props) {
  return (
    <div className="search-input">
      <Icon name="search" size={16} />
      <input
        type="search"
        aria-label={label}
        placeholder={placeholder}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
      {value && (
        <button type="button" className="clear-btn" aria-label="Clear search" onClick={() => onChange('')}>
          <Icon name="close" size={14} />
        </button>
      )}
    </div>
  );
}
