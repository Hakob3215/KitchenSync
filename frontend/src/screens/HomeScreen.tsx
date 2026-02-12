import React, { useState } from 'react';
import { API_URL , test_recipe } from '../../src/config';
import { 
  StyleSheet, 
  Text, 
  View, 
  TextInput, 
  TouchableOpacity, 
  ActivityIndicator, 
  Keyboard,
  Alert 
} from 'react-native';

export default function HomeScreen({ navigation }: any) {
  const [recipeText, setRecipeText] = useState('');
  const [loading, setLoading] = useState(false);
  const TESTING = false; // dummy recipe for testing without gemini api call

  // The Logic: Send Text to Backend
  const handleSubmit = async () => {
    if (!recipeText.trim()) {
      Alert.alert("Please paste a recipe first");
      return;
    }

    Keyboard.dismiss(); // Hide keyboard
    setLoading(true);
    let data;
    try {
      if (!TESTING){ // call gemini api
      const URL = `${API_URL}/recipe/`
      const response = await fetch(URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: recipeText }),
      });

      data = await response.json();
      } else { // use already generated json
      data = test_recipe;
      }

      if (data.error) {
        if(data.raw_response) {
          console.error("Raw API Response:", data.raw_response);
        }
        Alert.alert("Generation Failed", data.error);
        return;
      }

      console.log(JSON.stringify(data, null, 2));
      navigation.navigate('Recipe', { recipeData: data });
      
    } catch (error) {
      console.error(error);
      Alert.alert("Error", "Could not connect to backend. Is Python running?");
    } finally {
      setLoading(false);
    }
  };

  return (
    <View style={styles.container}>
      {/* 1. Title */}
      <Text style={styles.title}>KitchenSync</Text>
      <Text style={styles.subtitle}>Project Management for Dinner</Text>

      {/* 2. Input Box */}
      <TextInput
        style={styles.input}
        placeholder="Paste recipe..."
        placeholderTextColor="#666"
        multiline
        value={recipeText}
        onChangeText={setRecipeText}
      />

      {/* 3. Submit Button */}
      <TouchableOpacity 
        style={styles.button} 
        onPress={handleSubmit}
        disabled={loading}
      >
        {loading ? (
          <ActivityIndicator color="#fff" />
        ) : (
          <Text style={styles.buttonText}>Generate Timeline</Text>
        )}
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#fff',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 20,
  },
  title: {
    fontSize: 32,
    fontWeight: '800', // Extra bold
    color: '#333',
    marginBottom: 5,
  },
  subtitle: {
    fontSize: 16,
    color: '#666',
    marginBottom: 40,
  },
  input: {
    width: '100%',
    height: 150, // Tall box for pasting
    borderColor: '#ddd',
    borderWidth: 1,
    borderRadius: 12,
    padding: 15,
    backgroundColor: '#f9f9f9',
    fontSize: 16,
    marginBottom: 20,
    textAlignVertical: 'top', // For Android
  },
  button: {
    width: '100%',
    backgroundColor: '#007AFF', // Nice iOS Blue
    padding: 18,
    borderRadius: 12,
    alignItems: 'center',
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.2,
    shadowRadius: 5,
    elevation: 5, // For Android Shadow
  },
  buttonText: {
    color: '#fff',
    fontSize: 18,
    fontWeight: 'bold',
  }
});
