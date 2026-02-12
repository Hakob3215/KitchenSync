import { RecipeData, Task, ScheduledNode, Ingredient } from '../types';

export function scheduleRecipe(recipe: RecipeData): ScheduledNode[] {
    const { tasks, ingredients } = recipe;
    
    // 1. Build a map of all dependencies (Tasks + Ingredients)
    // Ingredients end at t=0 effectively.
    const nodeEndTimes = new Map<string, number>();
    
    // Initialize ingredients as completed at time 0
    ingredients.forEach(ing => {
        nodeEndTimes.set(ing.id, 0);
    });

    // 2. Scheduler State
    const result: ScheduledNode[] = [];
    let activeCursor = 0;
    
    // Helper to check if a task is ready
    // Returns the max end time of dependencies if ready, otherwise -1
    const getReadyTime = (task: Task): number => {
        let maxDepTime = 0;
        for (const depId of task.deps) {
            if (!nodeEndTimes.has(depId)) {
                return -1; // Dependency not yet processed
            }
            maxDepTime = Math.max(maxDepTime, nodeEndTimes.get(depId)!);
        }
        return maxDepTime;
    };

    // 3. Simulation Loop
    // We clone the task list to track what remains
    let remainingTasks = [...tasks];
    let madeProgress = true;

    while (remainingTasks.length > 0 && madeProgress) {
        madeProgress = false;
        
        // Find all tasks that are ready RIGHT NOW
        const readyTasks = remainingTasks.filter(t => getReadyTime(t) !== -1);
        
        if (readyTasks.length === 0) {
            console.error("Deadlock detected or missing dependencies!");
            break; // Safety break
        }

        // Separate into Active and Passive candidates
        const readyPassives = readyTasks.filter(t => t.type === 'passive');
        const readyActives = readyTasks.filter(t => t.type === 'active');

        // Priority 1: Process ALL ready passives immediately
        // Passive tasks don't block the human cursor, they just start when physics allows.
        for (const task of readyPassives) {
            const readyAt = getReadyTime(task);
            let startTime = readyAt;

            // Respect manual start time if provided (must be >= readyAt)
            if (task.manualStartTime !== undefined) {
                startTime = Math.max(startTime, task.manualStartTime);
            }

            const endTime = startTime + task.time;

            nodeEndTimes.set(task.id, endTime);
            result.push({
                id: task.id,
                label: task.label,
                type: 'passive',
                startTime,
                endTime,
                lane: 'passive',
                displayTime: task.time
            });

            // Remove from remaining
            remainingTasks = remainingTasks.filter(t => t.id !== task.id);
            madeProgress = true;
        }

        // Priority 2: Pick ONE active task
        if (readyActives.length > 0) {
            // OPTIMIZATION: Prefer tasks that can start IMMEDIATELY (readyAt <= activeCursor)
            // This fills "Passive Gaps" (e.g., chopping bacon while chicken slow cooks)
            
            // 1. Sort by "Can I start now?" then by "Original Index"
            readyActives.sort((a, b) => {
                // Modified: check manual start times
                // When sorting, we just want to know if it CAN be scheduled. 
                // However, if a user manually delayed a task, it might NOT be valid to pick it yet 
                // if we are currently at a time cursor BEFORE that manual time.
                // But the loop will just bump the cursor up to it anyway.
                
                // Prioritize tasks that respect the manual time closer to current cursor?
                // Actually, if I manually set a task to start at T=500, and Cursor=100.
                // It is "ready" in terms of dependencies (readyAt=0).
                // But efficient scheduling might want to pick another task that can fill the 100-500 gap.
                
                const startA = a.manualStartTime !== undefined ? Math.max(getReadyTime(a), a.manualStartTime) : getReadyTime(a);
                const startB = b.manualStartTime !== undefined ? Math.max(getReadyTime(b), b.manualStartTime) : getReadyTime(b);
                
                const distA = Math.max(0, startA - activeCursor); // How much idle time required?
                const distB = Math.max(0, startB - activeCursor);

                if (distA !== distB) {
                    return distA - distB; // Pick the one that creates smaller gap
                }
                
                // Tie-breaker: Keep original JSON order (stability)
                return tasks.indexOf(a) - tasks.indexOf(b);
            });

            const task = readyActives[0]; 
            const readyAt = getReadyTime(task);
            
            // Active tasks must start AFTER current cursor AND after dependencies
            let startTime = Math.max(activeCursor, readyAt);
            if (task.manualStartTime !== undefined) {
                 startTime = Math.max(startTime, task.manualStartTime);
            }
            const endTime = startTime + task.time;

            nodeEndTimes.set(task.id, endTime);
            activeCursor = endTime; // Move the human cursor

            result.push({
                id: task.id,
                label: task.label,
                type: 'active',
                startTime,
                endTime,
                lane: 'active',
                displayTime: task.time
            });

             // Remove from remaining
             remainingTasks = remainingTasks.filter(t => t.id !== task.id);
             madeProgress = true;
        }
    }

    // Sort by start time for rendering
    return result.sort((a, b) => a.startTime - b.startTime);
}
