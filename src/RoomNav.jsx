import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { ROOMS } from "./show/catalog";

export default function RoomNav({ roomId, onRoom, className }) {
  return (
    <ToggleGroup type="single" spacing={0.5} value={roomId} onValueChange={(next) => next && onRoom(next)} aria-label="Collections" className={className}>
      {ROOMS.map((room) => (
        <ToggleGroupItem
          key={room.id}
          value={room.id}
          className="h-11 rounded-full px-3 text-[14px] font-medium text-ink-soft transition-[background-color,color,transform] hover:bg-well hover:text-foreground active:scale-[0.97] data-[state=on]:bg-foreground data-[state=on]:text-paper @4xl:h-10 @4xl:px-4"
        >
          {room.name}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
}
