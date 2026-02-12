

import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { 
    View, 
    Text, 
    StyleSheet, 
    ScrollView, 
    Dimensions, 
    TouchableOpacity, 
    PanResponder,
    Alert,
    Modal,
    TextInput,
    PanResponderInstance
} from 'react-native';
import { 
    Gesture, 
    GestureDetector, 
    GestureHandlerRootView 
} from 'react-native-gesture-handler';
import { useNavigation, useRoute, RouteProp } from '@react-navigation/native';
import { StackNavigationProp } from '@react-navigation/stack';

import { scheduleRecipe } from '../engine/Scheduler';
import { Task, ScheduledNode, RecipeData } from '../types';

const { width } = Dimensions.get('window');
// const TIME_SCALE = 1.5; // Made dynamic
const MIN_SCALE = 0.5;
const MAX_SCALE = 3.0; 
const MIN_HEIGHT = 45; 

// ---------------- Sub Component for Performance & Logic Separation ---------------- 

const TaskItem = ({ 
    node, 
    handleTaskPress, 
    onLongPress,
    isDragged,
    bgColor, 
    isFinished,
    timeScale
}: any) => {

    const height = Math.max(node.displayTime * timeScale, MIN_HEIGHT);
    const top = node.startTime * timeScale;
    const isLeft = node.type === 'passive';
    
    // If dragged, we hide the real card (it is replaced by Ghost in parent)
    if (isDragged) {
        return <View />; 
    }

    return (

        <View
            style={[
                styles.cardNode,
                {
                    top,
                    height,
                    backgroundColor: bgColor,
                    left: isLeft ? (10 + (node.visualCol || 0) * 110) : '52%', 
                    width: isLeft ? 100 : '45%', 
                    right: isLeft ? undefined : 10,
                    zIndex: isLeft ? 1 : 2, 
                    borderColor: '#fff', 
                    borderWidth: 1, 
                    flexDirection: 'row', 
                    alignItems: 'center', 
                    padding: 0, 
                    overflow: 'hidden' 
                },
                isFinished && styles.cardFinished
            ]}
        >
            <TouchableOpacity 
                activeOpacity={0.8}
                onPress={() => handleTaskPress(node)}
                onLongPress={() => onLongPress(node)}
                delayLongPress={300} // slight delay to distinguish from tap
                style={{ flex: 1, height: '100%', padding: 4, justifyContent: 'flex-start' }}
            >
                 <View style={{ flexDirection: height < 45 ? 'row' : 'column', alignItems: height < 45 ? 'center' : 'flex-start' }}>
                    <Text style={[
                        styles.cardTime,
                        height < 45 && { width: 35, fontSize: 10, marginRight: 4 }
                    ]}>
                        {formatSec(node.displayTime)}
                    </Text>
                    <Text 
                        style={[styles.cardTitle, height < 45 && { flex: 1, fontSize: 12 }]} 
                        numberOfLines={height < 45 ? 1 : 3} 
                        ellipsizeMode='tail'
                    >
                        {node.label}
                    </Text>
                 </View>
            </TouchableOpacity>
        </View>
    );
};

// Helper for formatting logic inside component
const formatSec = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = Math.floor(sec % 60);
    return `${m}:${s < 10 ? '0' : ''}${s}`;
};

export default function RecipeScreen({ route }: any) {
  const { recipeData } = route.params;

  // State
  const [tasks, setTasks] = useState<Task[]>(recipeData.tasks || []);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isDragging, setIsDragging] = useState(false); // Track dragging state
  const [currentTime, setCurrentTime] = useState(0); // in seconds
  const scrollViewRef = useRef<ScrollView>(null);
  const scrollYRef = useRef(0); // Keep track of current scroll position

  // Edit Modal State
  const [selectedNode, setSelectedNode] = useState<ScheduledNode | null>(null);
  const [editMinutes, setEditMinutes] = useState('');
  const [editSeconds, setEditSeconds] = useState('');

  // TASK DRAGGING STATE
  const [draggedTask, setDraggedTask] = useState<string | null>(null);
  const [dragOffset, setDragOffset] = useState(0); // in pixels
  const [dragConstraints, setDragConstraints] = useState<{min: number, max: number} | null>(null);
  const [ghostY, setGhostY] = useState(0); // Visual position of dragged item
  
  const [timeScale, setTimeScale] = useState(1.5);
  const baseScale = useRef(1.5); // For pinch tracking
  const pinch = Gesture.Pinch()
    .onStart(() => {
        baseScale.current = timeScale;
    })
    .onUpdate((e) => {
        // e.scale is the relative scale of the pinch gesture
        const newScale = baseScale.current * e.scale;
        const clamped = Math.max(MIN_SCALE, Math.min(MAX_SCALE, newScale));
        // Use setTimeScale updater to trigger re-renders
        // NOTE: Updating state on every frame might be heavy? 
        // With only ~20 items it should be fine.
        // Use 'runOnJS' if using Reanimated, but here using state directly.
        // Gesture handler runs on UI thread usually, but .onUpdate here runs on JS thread unless worklet.
        // Since we are not using Reanimated's specialized hooks, this callback receives events on JS thread.
        setTimeScale(clamped);
    });

  // 1. Run Scheduler (Now dependent on 'tasks' state) AND Compute Columns
  const timeline: ScheduledNode[] = useMemo(() => {
     if (!recipeData) return [];
     const dynamicRecipe = { ...recipeData, tasks: tasks };
     const nodes = scheduleRecipe(dynamicRecipe);

     // --- VISUAL COLUMN ASSIGNMENT FOR PASSIVE TASKS ---
     // Like a calendar day view, we stacking passive tasks into columns if they overlap.
     const passiveNodes = nodes.filter(n => n.type === 'passive').sort((a,b) => a.startTime - b.startTime);
     const columns: number[] = []; // Stores the 'endTime' of the last item in each column

     // Map of ID -> Column Index
     const colMap = new Map<string, number>();

     for (const node of passiveNodes) {
         let placed = false;
         for (let i = 0; i < columns.length; i++) {
             // If this column is free (previous task ended before this one starts)
             if (columns[i] <= node.startTime) {
                 columns[i] = node.endTime;
                 colMap.set(node.id, i);
                 placed = true;
                 break;
             }
         }
         if (!placed) {
             // Create new column
             columns.push(node.endTime);
             colMap.set(node.id, columns.length - 1);
         }
     }

     // Apply to nodes
     return nodes.map(n => ({
         ...n,
         visualCol: n.type === 'passive' ? (colMap.get(n.id) || 0) : 0
     }));
  }, [recipeData, tasks]);

  const totalDuration = Math.max(...timeline.map(t => t.endTime), 0);
  const containerHeight = (totalDuration * timeScale) + 200; // Extra padding at bottom
  
  // Ref for PanResponder to access latest values (solving stale closure)
  const totalDurationRef = useRef(totalDuration);
  const isPlayingRef = useRef(isPlaying);
  const currentTimeRef = useRef(currentTime);

  useEffect(() => { 
      totalDurationRef.current = totalDuration;
      isPlayingRef.current = isPlaying;
      currentTimeRef.current = currentTime;
  }, [totalDuration, isPlaying, currentTime]);

  // 2. PanResponder for Dragging
  // Only create ONCE. Use Refs for dynamic values.
  const dragStartRef = useRef(0);
  
  const realPanResponder = useRef(
      PanResponder.create({
          onStartShouldSetPanResponder: () => !isPlayingRef.current, // Use Ref!
          onMoveShouldSetPanResponder: () => !isPlayingRef.current, // Use Ref!
          onPanResponderGrant: () => {
              if (isPlayingRef.current) return;
              setIsDragging(true); // Disable ScrollView
              dragStartRef.current = currentTimeRef.current; // Use Ref!
          },
          onPanResponderMove: (evt, gestureState) => {
              if (isPlayingRef.current) return; 
              const deltaSec = gestureState.dy / currentTimeScaleRef.current; // Dynamic Scale
              const newTime = Math.max(0, Math.min(totalDurationRef.current, dragStartRef.current + deltaSec));
              setCurrentTime(newTime);
          },
          onPanResponderRelease: () => {
              setIsDragging(false); // Re-enable ScrollView
          },
          onPanResponderTerminate: () => {
              setIsDragging(false); // Safety Re-enable
          },
          onPanResponderTerminationRequest: () => false, // Don't let ScrollView steal it back
      })
  ).current;

  // Track scroll position for other features if needed
  
  const currentTimeScaleRef = useRef(timeScale);
  useEffect(() => { currentTimeScaleRef.current = timeScale }, [timeScale]);

  const handleScroll = (event: any) => {
      scrollYRef.current = event.nativeEvent.contentOffset.y;
  };

  // 2. Timer Logic
  useEffect(() => {
    let interval: NodeJS.Timeout;
    if (isPlaying) {
      interval = setInterval(() => {
        setCurrentTime((prev) => {
           const nextTime = prev + 1;
           return nextTime;
        });
      }, 1000); 
    }
    return () => clearInterval(interval);
  }, [isPlaying]);

  // Helper: Format Seconds to MM:SS
  const formatTime = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = Math.floor(sec % 60);
    return `${m}:${s < 10 ? '0' : ''}${s}`;
  };

  // Helper: Get Node Status Color
  const getNodeColor = (node: ScheduledNode) => {
      if (currentTime >= node.endTime) return '#E0E0E0'; // Gray
      if (currentTime >= node.startTime) return '#4CD964'; // Green
      if (node.type === 'active') return '#007AFF'; // Blue
      return '#FF9500'; // Orange
  };

  // --- Handlers ---

  const handleTaskLongPress = (node: ScheduledNode) => {
    if (isPlaying) return;

    // 1. Calculate Constraints
    // EARLIEST: Max end time of dependencies
    // LATEST: Min start time of dependents (children)
    const task = tasks.find(t => t.id === node.id);
    if (!task) return;

    // Dependencies (Parents) -> Min Start Time
    let earliestStart = 0;
    task.deps.forEach(depId => {
        const depNode = timeline.find(n => n.id === depId);
        if (depNode) {
            earliestStart = Math.max(earliestStart, depNode.endTime);
        }
    });

    // Dependents (Children) -> Max End Time
    // A child depends on THIS node. 
    // We must ensure (NewStart + Duration) <= ChildStart
    // So NewStart <= ChildStart - Duration
    let latestStart = Number.MAX_SAFE_INTEGER;
    
    // Find children
    const children = tasks.filter(t => t.deps.includes(node.id));
    children.forEach(child => {
        const childNode = timeline.find(n => n.id === child.id);
        if (childNode) {
            // The child starts at childNode.startTime.
            // If we move THIS node, the child WON'T move in this interaction model (strict slack).
            // So we must finish before child *currently* starts.
            latestStart = Math.min(latestStart, childNode.startTime - node.displayTime);
        }
    });

    if (latestStart === Number.MAX_SAFE_INTEGER) latestStart = totalDuration * 2; // Arbitrary future

    // If 'Left Shift' made the schedule tight, earliest might be > latestStart?
    // This happens if the Scheduler pushed the child immediately after parent.
    // In that case, slack is 0.
    if (latestStart < earliestStart) latestStart = earliestStart;

    setIsDragging(true); // Disable scroll
    setDraggedTask(node.id);
    setDragConstraints({ min: earliestStart * timeScale, max: latestStart * timeScale });
    setDragOffset(node.startTime * timeScale);

    // Haptic?
  };

  const taskPanResponder = useRef(
    PanResponder.create({
        onStartShouldSetPanResponder: () => !!draggedTask, 
        onMoveShouldSetPanResponder: () => !!draggedTask,
        onPanResponderGrant: () => {
             // Handled by state trigger usually
        },
        onPanResponderMove: (evt, gestureState) => {
             // We need access to the CURRENT dragged task state constraints
             // This is hard inside PanResponder Ref.
             // We'll use a Ref for 'dragConstraints' pattern again or a simpler approach:
             // We are not attaching this to a permanent View. We attach to the Drag Overlay.
        },
        onPanResponderRelease: () => {}
    })
  ).current;

  // We need a Dynamic PanResponder for the Drag Ghost
  // because we need access to 'dragConstraints' which changes.
  // OR use refs.
// removed duplicate dragConstraintsRef declaration
  const draggedTaskRef = useRef<string | null>(null);

  useEffect(() => {
      dragConstraintsRef.current = dragConstraints;
      draggedTaskRef.current = draggedTask;
  }, [dragConstraints, draggedTask]);

  const ghostPanResponder = useRef(
      PanResponder.create({
          onStartShouldSetPanResponder: () => true,
          onPanResponderGrant: () => {},
          onPanResponderMove: (evt, gestureState) => {
               if (!dragConstraintsRef.current) return;
               
               // Delta 'dy' is from the touch start.
               // We need the original position.
               // Let's assume the user touches and we snap to center?
               // Or clearer: 'dragOffset' is the ABSOLUTE Y position.
               // But we don't know the exact touch start Y relative to scroll view easily.
               
               // Simpler: We tracked the initial 'startTime' in handleLongPress?
               // No, we tracked 'dragOffset' as the node's current Top.
               // Let's rely on gestureState.moveY and an offset? No complicated.
               
               // EASIEST: Just add dy to the initial offset. 
               // BUT 'dy' resets on every new gesture? Yes.
               // We are in one continuous gesture since the LongPress?
               // Actually, LongPress usually triggers a state change, and we need *another* touch to drag?
               // No, standard UX is "Press, Hold, Drag".
               // On React Native, LongPress + Drag handling is tricky with TouchableOpacity.
               // Better: Use `onPressIn` to arm a timer, if moves, cancel. If holds, trigger Drag Mode.
               // Once in Drag Mode, the user is still holding perfectly still?
               // If we switch views, we might lose the responder.
               
               // PROPOSAL: Use a strict "Edit Mode" toggle? Or just "Press and Hold" triggers the mode,
               // and the user must lift and touch the "Ghost" to move it?
               // User asked: "Ideally its a touch and hold then you enter drag mode".
               
               // Let's do: Long Press -> Enters "Visual Drag Mode" (Yellow Box appears).
               // User lifts finger.
               // User touches the Task (which is now highlighted/draggable) and drags it.
               // User releases. Saved.
          },
      })
  ).current;


  // ---------------- DRAG AND DROP HANDLERS (PASSED TO CHILD) ----------------

  const startDragMode = (node: ScheduledNode) => {
    if (isPlaying) return; // Cannot drag while playing
    
    const task = tasks.find(t => t.id === node.id);
    if (!task) return;

    // 1. Calculate Constraints
    // Dependencies (Parents) -> Min Start Time
    let earliestStart = 0;
    task.deps.forEach(depId => {
        const depNode = timeline.find(n => n.id === depId);
        if (depNode) {
            earliestStart = Math.max(earliestStart, depNode.endTime);
        }
    });

    // Dependents (Children) -> Max Start Time
    // The latest this task can start is such that it finishes before any child needs to start.
    // Child Start >= My End = My Start + My Duration
    // So My Start <= Child Start - My Duration
    let latestStart = Number.MAX_SAFE_INTEGER;
    const children = tasks.filter(t => t.deps.includes(node.id));
    
    // We need to look at the scheduled start time of children, BUT
    // since we are moving THIS node, the children's start time might change?
    // Actually, in a static dependency graph, purely based on other nodes' fixed positions?
    // If children are "floating" based on me, then I can push them?
    // Current Scheduler: Respects dependencies.
    // If I move a parent, children should just respect it.
    // But for "Rescheduling", we generally want to fit into the 'available slot'.
    // If I push a task late, it should push children.
    // However, to keep it simple: Let's assume we are moving it within the *current* gap.
    // OR we just set constraints based on Fixed Neighbors.
    
    children.forEach(child => {
        const childNode = timeline.find(n => n.id === child.id);
        if (childNode) {
             // If child is manual, its start is fixed.
             // If child is automatic, it depends on me.
             // If I move, it will move.
             // So theoretical max is Infinite?
             // But maybe we want to constrain it to "before the next fixed event"?
             // For now, let's allow dragging anywhere after dependencies?
             // But user asked for "Constraint Field".
             // Let's stick to "Between Immediate Neighbors" logic?
             // ACTUALLY: The original request was "I should be able to drag tasks".
             // If I drag a task 10 mins later, all children should shift.
             // But the yellow box implies constraints.
             // Let's implement the 'Safe Zone' constraint for now:
             // Min = Max(Dep Ends), Max = Min(Child Starts - Duration).
             // If no children, Max = Recipe End + Buffer.
             
             // NOTE: Using current scheduled start of children might be restrictive if they can move.
             // But let's start with rigid constraints.
             latestStart = Math.min(latestStart, childNode.startTime - node.displayTime);
        }
    });

    if (latestStart === Number.MAX_SAFE_INTEGER) latestStart = (totalDuration * 1.5) + 600; // Reasonable upper bound
    if (latestStart < earliestStart) latestStart = earliestStart; // No slack

    const startY = node.startTime * timeScale;
    const min = earliestStart * timeScale;
    const max = latestStart * timeScale;

    // 2. Set State
    setIsDragging(true); // Disables Scroll
    setDraggedTask(node.id);
    setDragConstraints({ min, max });
    setGhostY(startY); // Initial Ghost Pos
  };


  // Need a Ref for confirmDrag to access current state inside PanResponder closure
  const confirmDragRef = useRef((finalY: number) => {});

  const confirmDrag = (finalY: number) => {
      // 1. Clamp
      let clampedY = finalY;
       if (dragConstraints) {
          clampedY = Math.max(dragConstraints.min, Math.min(dragConstraints.max, finalY));
      }

      // 2. Convert to Time
      const newStartTime = clampedY / timeScale;

      // 3. Commit to State
      if (draggedTask) {
          setTasks(prev => prev.map(t => {
              if (t.id === draggedTask) {
                  return { ...t, manualStartTime: newStartTime };
              }
              return t;
          }));
      }

      // 4. Reset
      setIsDragging(false);
      setDraggedTask(null);
      setDragConstraints(null);
  };
  
  // Keep the Ref up to date with the latest closure
  useEffect(() => {
    confirmDragRef.current = confirmDrag;
  });
    
  // Ghost Responder for "Lift and Drag"
  const ghostDragStartY = useRef(0);
  
  const ghostResponder = useRef(
      PanResponder.create({
          onStartShouldSetPanResponder: () => true,
          onMoveShouldSetPanResponder: () => true,
          onPanResponderGrant: (evt, gestureState) => {
             // Capture start 
             ghostDragStartY.current = ghostYRef.current;
          },
          onPanResponderMove: (evt, gestureState) => {
              const { min, max } = dragConstraintsRef.current || {min:0, max:99999};
              const rawY = ghostDragStartY.current + gestureState.dy;
              const clampedY = Math.max(min, Math.min(max, rawY));
              setGhostY(clampedY);
          },
          onPanResponderRelease: (evt, gestureState) => {
              const sY = ghostDragStartY.current + gestureState.dy;
              // START EDIT: Call via Ref
              confirmDragRef.current(sY);
              // END EDIT
          }
      })
  ).current;

  // Sync refs for responder
  const dragConstraintsRef = useRef(dragConstraints);
  useEffect(() => { dragConstraintsRef.current = dragConstraints }, [dragConstraints]);
  
  const ghostYRef = useRef(0);
  useEffect(() => { ghostYRef.current = ghostY }, [ghostY]);



  const handleTaskPress = (node: ScheduledNode) => {
      if (draggedTask) {
          // If we tap outside, cancel?
          setDraggedTask(null);
          setIsDragging(false);
          return;
      }
      
      setIsPlaying(false); // Pause when editing
      setSelectedNode(node);
      
      const m = Math.floor(node.displayTime / 60);
      const s = node.displayTime % 60;
      setEditMinutes(m.toString());
      setEditSeconds(s.toString());
  };

  const handleSaveEdit = () => {
    if (!selectedNode) return;

    const m = parseInt(editMinutes) || 0;
    const s = parseInt(editSeconds) || 0;
    const newTotalSeconds = (m * 60) + s;

    if (newTotalSeconds <= 0) {
        Alert.alert("Invalid Time", "Task must take at least 1 second.");
        return;
    }

    // Update the task in the 'tasks' state
    setTasks(prevTasks => prevTasks.map(t => {
        if (t.id === selectedNode.id) {
            return { ...t, time: newTotalSeconds };
        }
        return t;
    }));

    setSelectedNode(null);
  };

  const handleDeleteTask = () => {
      if (!selectedNode) return;

      Alert.alert(
          "Delete Task",
          "Are you sure? This will remove the task and update the schedule.",
          [
              { text: "Cancel", style: "cancel" },
              { text: "Delete", style: "destructive", onPress: () => performDelete(selectedNode.id) }
          ]
      );
  };

  const performDelete = (deletedId: string) => {
      // 1. Remove the task
      // 2. Remove this task ID from 'deps' of all other tasks (so they don't get stuck)
      setTasks(prevTasks => {
          const filtered = prevTasks.filter(t => t.id !== deletedId);
          return filtered.map(t => ({
              ...t,
              deps: t.deps.filter(d => d !== deletedId)
          }));
      });
      setSelectedNode(null);
  };

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
        <GestureDetector gesture={pinch}>
            <View style={styles.container}>
            {/* HEADER & CONTROLS */}
            <View style={styles.headerContainer}>
                <Text style={styles.timerDisplay}>{formatTime(currentTime)}</Text>
                <TouchableOpacity 
                    style={[styles.playButton, isPlaying ? styles.pauseBtn : styles.playBtn]}
                    onPress={() => setIsPlaying(!isPlaying)}
                >
                    <Text style={styles.btnText}>{isPlaying ? "PAUSE" : "START COOKING"}</Text>
                </TouchableOpacity>
            </View>

            {/* TIMELINE SCROLL AREA */}
            <ScrollView 
                ref={scrollViewRef}
                style={styles.scrollContainer} 
                contentContainerStyle={{ height: containerHeight }}
                onScroll={handleScroll}
                scrollEventThrottle={16}
                scrollEnabled={!isPlaying && !isDragging} // Disable scroll while auto-playing OR dragging start
            >
          {/* 1. CENTRAL NOODLE PATH */}
          <View style={[styles.centralLine, { height: containerHeight, zIndex: 0 }]} />

          {/* ADDED: YELLOW CONSTRAINT FIELD */}
          {draggedTask && dragConstraints && (
              <View style={{
                  position: 'absolute',
                  top: dragConstraints.min,
                  height: Math.max(0, dragConstraints.max - dragConstraints.min + (timeline.find(n=>n.id===draggedTask)?.displayTime||0)*timeScale),
                  left: 0,
                  right: 0,
                  backgroundColor: 'rgba(255, 204, 0, 0.2)', // Yellow transparent
                  borderTopWidth: 1,
                  borderBottomWidth: 1,
                  borderColor: '#FFCC00',
                  zIndex: 0
              }} />
          )}

          {/* 2. THE PLAYHEAD (MEATBALL) */}
          <View 
            style={[
                styles.playheadLine, 
                { top: currentTime * timeScale }
            ]}
            {...realPanResponder.panHandlers} 
          >
              <View style={[styles.playheadBall, !isPlaying && styles.playheadBallDraggable]} />
          </View>

          {/* 3. TASK CARDS */}
          {timeline.map((node, index) => {
              const bgColor = getNodeColor(node);
              const isFinished = currentTime >= node.endTime;
              const isDragged = node.id === draggedTask;

              // Render Ghost ONLY if this is the dragged task
              if (isDragged) {
                  const dim = timeline.find(n => n.id === draggedTask);
                  const h = dim ? Math.max(dim.displayTime * timeScale, MIN_HEIGHT) : 50;
                  const isL = dim?.type === 'passive';
                  
                  // Return Ghost View
                  return (
                      <View
                        key={node.id + "_ghost"}
                        style={[
                            styles.cardNode,
                            {
                                top: ghostY, // Managed by Parent State
                                height: h,
                                backgroundColor: bgColor,
                                left: isL ? (10 + (dim?.visualCol || 0) * 110) : '52%', 
                                width: isL ? 100 : '45%', 
                                zIndex: 9999, // Highlight
                                borderColor: '#FFCC00', 
                                borderWidth: 3,
                                shadowOpacity: 0.5,
                                shadowRadius: 10,
                                elevation: 10
                            }
                        ]}
                        {...ghostResponder.panHandlers}
                      >
                         <View style={{ padding: 8, flexDirection: 'row', alignItems: 'center' }}>
                            <Text style={styles.cardTime}>{formatSec(node.displayTime)}</Text>
                            <Text style={styles.cardTitle}>{node.label}</Text>
                         </View>
                      </View>
                  );
              }

              // Normal Card
              return (
                  <TaskItem 
                    key={node.id}
                    node={node}
                    handleTaskPress={handleTaskPress}
                    onLongPress={startDragMode}
                    isDragged={false}
                    bgColor={bgColor}
                    isFinished={isFinished}
                    timeScale={timeScale}
                  />
              );
          })}
      </ScrollView>

      {/* EDIT MODAL */}
      <Modal
        animationType="slide"
        transparent={true}
        visible={!!selectedNode}
        onRequestClose={() => setSelectedNode(null)}
      >
        <View style={styles.modalOverlay}>
            <View style={styles.modalContent}>
                <Text style={styles.modalTitle}>Edit Task</Text>
                <Text style={styles.modalSubtitle}>{selectedNode?.label}</Text>

                {/* Time Editor */}
                <View style={styles.timeInputContainer}>
                    <View style={styles.timeInputGroup}>
                        <Text style={styles.inputLabel}>Min</Text>
                        <TextInput 
                            style={styles.timeInput} 
                            keyboardType="numeric"
                            value={editMinutes}
                            onChangeText={setEditMinutes}
                            selectTextOnFocus
                        />
                    </View>
                    <Text style={styles.timeColon}>:</Text>
                    <View style={styles.timeInputGroup}>
                        <Text style={styles.inputLabel}>Sec</Text>
                        <TextInput 
                            style={styles.timeInput} 
                            keyboardType="numeric"
                            value={editSeconds}
                            onChangeText={setEditSeconds}
                            selectTextOnFocus
                        />
                    </View>
                </View>

                {/* Action Buttons */}
                <View style={styles.modalButtons}>
                    <TouchableOpacity style={styles.deleteButton} onPress={handleDeleteTask}>
                        <Text style={styles.deleteText}>Delete</Text>
                    </TouchableOpacity>

                    <View style={styles.rightButtons}>
                        <TouchableOpacity style={styles.cancelButton} onPress={() => setSelectedNode(null)}>
                            <Text style={styles.cancelText}>Cancel</Text>
                        </TouchableOpacity>
                        <TouchableOpacity style={styles.saveButton} onPress={handleSaveEdit}>
                            <Text style={styles.saveText}>Save</Text>
                        </TouchableOpacity>
                    </View>
                </View>
            </View>
        </View>
      </Modal>

            </View>
        </GestureDetector>
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#fff',
  },
  headerContainer: {
    paddingTop: 50,
    paddingBottom: 20,
    paddingHorizontal: 20,
    backgroundColor: '#fff',
    borderBottomWidth: 1,
    borderBottomColor: '#eee',
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    zIndex: 10
  },
  timerDisplay: {
      fontSize: 32,
      fontWeight: '900',
      fontVariant: ['tabular-nums'], 
      color: '#333'
  },
  playButton: {
      paddingVertical: 10,
      paddingHorizontal: 20,
      borderRadius: 20,
  },
  playBtn: { backgroundColor: '#007AFF' },
  pauseBtn: { backgroundColor: '#FF3B30' },
  btnText: { color: '#fff', fontWeight: 'bold' },

  scrollContainer: {
      flex: 1,
      backgroundColor: '#FAFAFA'
  },
  centralLine: {
      position: 'absolute',
      left: '50%',
      width: 4,
      backgroundColor: '#E5E5EA',
      marginLeft: -2, 
  },
  playheadLine: {
      position: 'absolute',
      width: '100%',
      borderTopWidth: 2,
      borderTopColor: '#FF2D55',
      zIndex: 100, 
      alignItems: 'center',
      justifyContent: 'center'
  },
  playheadBall: {
      width: 12,
      height: 12,
      borderRadius: 6,
      backgroundColor: '#FF2D55',
      marginTop: -7, 
  },
  playheadBallDraggable: {
      width: 20, 
      height: 20,
      borderRadius: 10,
      marginTop: -11,
      transform: [{ scale: 1.2 }], // Make it pop when paused
      shadowColor: "#000",
      shadowOffset: { width: 0, height: 2 },
      shadowOpacity: 0.3,
      shadowRadius: 4,
  },
  cardNode: {
      position: 'absolute',
      borderRadius: 8,
      padding: 8,
      // justifyContent: 'center', // <-- REMOVED (was centering vertically)
      shadowColor: '#000',
      shadowOpacity: 0.1,
      shadowRadius: 3,
      shadowOffset: {width: 0, height: 2},
      elevation: 2
  },
  cardFinished: {
      opacity: 0.5,
      backgroundColor: '#ddd'
  },
  cardTime: {
      fontSize: 10,
      color: 'rgba(255,255,255,0.8)',
      fontWeight: 'bold',
      marginBottom: 2
  },
  cardTitle: {
      fontSize: 12,
      color: '#fff',
      fontWeight: '600'
  },
  cardDuration: {
      fontSize: 10,
      color: 'rgba(255,255,255,0.7)',
      marginTop: 2
  },

  // MODAL STYLES
  modalOverlay: {
      flex: 1,
      backgroundColor: 'rgba(0,0,0,0.5)',
      justifyContent: 'center',
      alignItems: 'center',
      padding: 20
  },
  modalContent: {
      backgroundColor: '#fff',
      width: '100%',
      padding: 24,
      borderRadius: 16,
      elevation: 5,
      shadowColor: '#000',
      shadowOpacity: 0.2,
      shadowRadius: 10
  },
  modalTitle: {
      fontSize: 20,
      fontWeight: 'bold',
      marginBottom: 8,
      color: '#333'
  },
  modalSubtitle: {
      fontSize: 14,
      color: '#666',
      marginBottom: 20,
      fontStyle: 'italic'
  },
  timeInputContainer: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      marginBottom: 24
  },
  timeInputGroup: {
      alignItems: 'center'
  },
  inputLabel: {
      fontSize: 12,
      color: '#888',
      marginBottom: 4
  },
  timeInput: {
      width: 80,
      height: 60,
      borderWidth: 1,
      borderColor: '#ddd',
      borderRadius: 12,
      fontSize: 28,
      textAlign: 'center',
      fontWeight: 'bold',
      color: '#333',
      backgroundColor: '#f9f9f9'
  },
  timeColon: {
      fontSize: 30,
      fontWeight: 'bold',
      color: '#333',
      marginHorizontal: 10,
      marginTop: 15
  },
  modalButtons: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center'
  },
  rightButtons: {
      flexDirection: 'row',
      gap: 12
  },
  deleteButton: {
      padding: 12,
  },
  deleteText: {
      color: '#FF3B30',
      fontWeight: '600'
  },
  cancelButton: {
      paddingVertical: 12,
      paddingHorizontal: 16,
      borderRadius: 8,
      backgroundColor: '#f2f2f2'
  },
  cancelText: {
      color: '#333',
      fontWeight: '600'
  },
  saveButton: {
      paddingVertical: 12,
      paddingHorizontal: 20,
      borderRadius: 8,
      backgroundColor: '#007AFF'
  },
  saveText: {
      color: '#fff',
      fontWeight: '600'
  }
});
