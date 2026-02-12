export interface IngredientState {
  label: string;
  disable_tasks: string[];
}

export interface Ingredient {
  id: string;
  name: string;
  states: IngredientState[];
}

export interface Task {
  id: string;
  label: string;
  type: 'active' | 'passive';
  time: number; // in seconds
  deps: string[];
  manualStartTime?: number; // User-defined override
}

export interface RecipeData {
  meta: {
    title: string;
    total_time?: number;
  };
  ingredients: Ingredient[];
  tasks: Task[];
}

export interface ScheduledNode {
  id: string;
  label: string;
  type: 'active' | 'passive';
  startTime: number;
  endTime: number;
  lane: 'active' | 'passive';
  displayTime: number; // Duration
  visualCol?: number; // For overlapping passive tasks
}
