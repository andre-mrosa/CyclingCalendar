// Offline only. See roads.md for source, licence and build instructions.
import com.graphhopper.*;
import com.graphhopper.config.*;
import com.graphhopper.util.*;
import static com.graphhopper.json.Statement.If;
import static com.graphhopper.json.Statement.Op.MULTIPLY;
import java.nio.file.*;
import java.util.stream.IntStream;

public class RoadMatrix {
    public static void main(String[] args) throws Exception {
        var root = Path.of(".qa-tools");
        var points = Files.readAllLines(root.resolve("points.csv")).stream().map(line -> {
            String[] values = line.split(",");
            return new double[]{Double.parseDouble(values[0]), Double.parseDouble(values[1])};
        }).toArray(double[][]::new);
        GraphHopper hopper = new GraphHopper();
        hopper.setOSMFile(root.resolve("portugal.osm.pbf").toString());
        hopper.setGraphHopperLocation(root.resolve("car-graph").toString());
        hopper.setEncodedValuesString("car_access, car_average_speed, road_access, road_environment");
        var model = GHUtility.loadCustomModelFromJar("car.json");
        model.addToPriority(If("road_environment == FERRY", MULTIPLY, "0"));
        hopper.setProfiles(new Profile("car").setCustomModel(model));
        hopper.getCHPreparationHandler().setCHProfiles(new CHProfile("car"));
        hopper.importOrLoad();
        int n = points.length;
        byte[] matrix = new byte[n*n*2];
        IntStream.range(0,n).parallel().forEach(i -> {
            for (int j=0; j<n; j++) {
                if (i==j) continue;
                var a = points[i];
                var b = points[j];
                var request = new GHRequest(a[0],a[1],b[0],b[1]).setProfile("car")
                    .putHint("instructions",false).putHint("calc_points",false);
                var response = hopper.route(request);
                if (response.hasErrors()) continue;
                var path = response.getBest();
                var ends = path.getWaypoints();
                if (ends.size()!=2 || far(a,ends,0) || far(b,ends,1)) continue;
                int units = (int)Math.round(path.getDistance()/100);
                if (units < 1 || units > 65535) continue;
                int offset = 2*(i*n+j);
                matrix[offset]=(byte)units;
                matrix[offset+1]=(byte)(units>>8);
            }
            if (i%10==0) System.out.println("Row "+i);
        });
        hopper.close();
        Files.write(root.resolve("roads.bin"),matrix);
    }

    static boolean far(double[] p, PointList ends, int idx) {
        return DistanceCalcEarth.DIST_EARTH.calcDist(p[0],p[1],ends.getLat(idx),ends.getLon(idx)) > 1500;
    }
}
