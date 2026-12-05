import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar.tsx';

export function CorgiAvatar({ name, imageUrl }: { name: string; imageUrl: string | null }) {
  return (
    <Avatar size="lg">
      {imageUrl !== null && <AvatarImage src={imageUrl} alt={name} />}
      <AvatarFallback>{name.charAt(0).toUpperCase()}</AvatarFallback>
    </Avatar>
  );
}
