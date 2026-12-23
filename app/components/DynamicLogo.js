export default function DynamicLogo({ className = '' }) {
    // Serve the original scalable artwork without the image optimisation API.
    // eslint-disable-next-line @next/next/no-img-element
    return <img src="/logo.svg" width="42" height="42" alt="" className={`shrink-0 ${className}`} />;
}
