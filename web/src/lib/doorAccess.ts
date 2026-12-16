/** A resident may open only the doors they belong to; an admin may open any door. */
export function canOpenDoor(me: { isAdmin: boolean; houses: string[] }, houseNo: string): boolean {
  return me.isAdmin || (houseNo !== '' && me.houses.includes(houseNo))
}
