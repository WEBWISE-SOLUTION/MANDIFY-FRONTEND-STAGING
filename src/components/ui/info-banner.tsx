import { Info } from "lucide-react";

interface InfoBannerProps {
  message: string;
}

export function InfoBanner({ message }: InfoBannerProps) {
  return (
    <div className="mt-2 text-xs bg-blue-50 text-blue-700 px-3 py-2 rounded-md">
      <Info className="h-3 w-3 inline mr-1" />
      <span dangerouslySetInnerHTML={{ __html: message }} />
    </div>
  );
}
