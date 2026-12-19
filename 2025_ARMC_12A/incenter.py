import matplotlib.pyplot as plt
from matplotlib.patches import Circle

# Define points for a scalene triangle (A, B, C)
A = (0, 0)
B = (4, 0)
C = (1, 3)

# Approximate coordinates for incenter and excenters (calculated manually for this triangle)
# Incenter I: weighted average by side lengths
a = ((B[0]-C[0])**2 + (B[1]-C[1])**2)**0.5  # BC ≈ 3.606
b = ((A[0]-C[0])**2 + (A[1]-C[1])**2)**0.5  # AC ≈ 3.162
c = ((A[0]-B[0])**2 + (A[1]-B[1])**2)**0.5  # AB = 4
I = ((a*A[0] + b*B[0] + c*C[0]) / (a+b+c), (a*A[1] + b*B[1] + c*C[1]) / (a+b+c))  # ≈ (1.695, 0.848)

# Excenters (formulas: I_A = (-aA + bB + cC)/(-a + b + c), etc.)
I_A = ((-a*A[0] + b*B[0] + c*C[0]) / (-a + b + c), (-a*A[1] + b*B[1] + c*C[1]) / (-a + b + c))  # ≈ (-0.838, -1.258)
I_B = ((a*A[0] - b*B[0] + c*C[0]) / (a - b + c), (a*A[1] - b*B[1] + c*C[1]) / (a - b + c))  # ≈ (6.838, -1.258)
I_C = ((a*A[0] + b*B[0] - c*C[0]) / (a + b - c), (a*A[1] + b*B[1] - c*C[1]) / (a + b - c))  # ≈ (1.5, 4.5)

# Plot setup
fig, ax = plt.subplots(figsize=(10, 10))
ax.plot([A[0], B[0], C[0], A[0]], [A[1], B[1], C[1], A[1]], 'k-', linewidth=2, label='Triangle ABC')

# Plot points with labels
points = {'I': I, 'I_A': I_A, 'I_B': I_B, 'I_C': I_C}
colors = {'I': 'blue', 'I_A': 'red', 'I_B': 'red', 'I_C': 'red'}
for label, pt in points.items():
    ax.plot(*pt, marker='o', color=colors[label], markersize=8)
    ax.text(pt[0] + 0.1, pt[1] + 0.1, label, fontsize=12, color=colors[label])

ax.text(A[0] - 0.2, A[1] - 0.2, 'A', fontsize=12, fontweight='bold')
ax.text(B[0] + 0.1, B[1] - 0.2, 'B', fontsize=12, fontweight='bold')
ax.text(C[0] + 0.1, C[1] + 0.1, 'C', fontsize=12, fontweight='bold')

# Define segments: incenter-excenter (group 1) and excenter-excenter (group 2)
group1_segments = [(I, I_A), (I, I_B), (I, I_C)]  # Blue circles
group2_segments = [(I_A, I_B), (I_A, I_C), (I_B, I_C)]  # Red circles

# Plot segments and circles
for seg in group1_segments:
    p1, p2 = seg
    ax.plot([p1[0], p2[0]], [p1[1], p2[1]], 'g--', linewidth=1)
    center = ((p1[0] + p2[0]) / 2, (p1[1] + p2[1]) / 2)
    radius = ((p2[0] - p1[0])**2 + (p2[1] - p1[1])**2)**0.5 / 2
    circle = Circle(center, radius, fill=False, color='blue', linestyle='-', linewidth=1.5, alpha=0.7)
    ax.add_patch(circle)

for seg in group2_segments:
    p1, p2 = seg
    ax.plot([p1[0], p2[0]], [p1[1], p2[1]], 'g--', linewidth=1)
    center = ((p1[0] + p2[0]) / 2, (p1[1] + p2[1]) / 2)
    radius = ((p2[0] - p1[0])**2 + (p2[1] - p1[1])**2)**0.5 / 2
    circle = Circle(center, radius, fill=False, color='red', linestyle='-', linewidth=1.5, alpha=0.7)
    ax.add_patch(circle)

# Annotations for example circles (one from each group)
ax.annotate('Circle with diam. I-I_A\n(passes through B, C)', xy=center, xytext=(center[0]+1, center[1]+1),
            arrowprops=dict(facecolor='black', shrink=0.05), fontsize=10)
# Add similar annotations as needed for clarity

# Set limits, aspect, legend, and title
ax.set_xlim(-2, 8)
ax.set_ylim(-3, 6)
ax.set_aspect('equal')
ax.legend(loc='upper right')
plt.title('Triangle ABC with Incenter, Excenters, Segments, and Associated Circles', fontsize=14)
plt.grid(True, linestyle='--', alpha=0.5)
plt.show()