declare module 'virtual:stroke-groups' {
  const groups: Record<string, (() => Promise<{ default: import('../../shared/strokeOrder').StrokeGroup }>) | undefined>
  export default groups
}
