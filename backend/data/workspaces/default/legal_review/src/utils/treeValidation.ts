import type { NodeType } from '../types';

export function canCreateNode(parentType: NodeType | null, childType: NodeType): boolean {
  // Root level (no parent) - only projects allowed
  if (parentType === null) {
    return childType === 'project';
  }
  
  // Project or Folder - can create folders and files, but NOT projects
  if (parentType === 'project' || parentType === 'folder') {
    return childType === 'folder' || childType === 'file';
  }
  
  // File level - cannot create anything
  return false;
}

export function getAllowedActions(nodeType: NodeType | null): Array<'create' | 'rename' | 'delete' | 'view'> {
  if (nodeType === null) {
    return ['create'];  // Root level - only create
  }
  
  if (nodeType === 'project') {
    return ['create', 'rename', 'delete'];
  }
  
  if (nodeType === 'folder') {
    return ['create', 'rename', 'delete'];
  }
  
  if (nodeType === 'file') {
    return ['rename', 'delete', 'view'];
  }
  
  return [];
}
