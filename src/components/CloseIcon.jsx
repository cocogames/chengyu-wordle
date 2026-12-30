export default ({
  class: className = '',
  height = 24,
  label = 'Close dialog',
  width = 24,
  ...props
}) => (
  <button
    type="button"
    class={`${className} close-button`}
    aria-label={label}
    {...props}
  >
    <svg
      viewBox="0 0 24 24"
      width={width}
      height={height}
      aria-hidden="true"
      focusable="false"
    >
      <path
        fill="currentColor"
        d="M19 6.41L17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z"
      />
    </svg>
  </button>
);
