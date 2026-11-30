export interface StudentPin {
  id: string;
  lat: number;
  lng: number;
  name: string;
  description?: string;
  talkedAbout?: string;
  pendingTopic?: string;
  timestamp: number;
}

const LOCAL_STORAGE_KEY = 's13_student_pins';

export function loadLocalStudents(): StudentPin[] {
  try {
    const data = localStorage.getItem(LOCAL_STORAGE_KEY);
    if (data) {
      return JSON.parse(data) as StudentPin[];
    }
  } catch (err) {
    console.error('Error loading students from localStorage:', err);
  }
  return [];
}

export function saveLocalStudents(pins: StudentPin[]): void {
  try {
    localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(pins));
  } catch (err) {
    console.error('Error saving students to localStorage:', err);
  }
}
